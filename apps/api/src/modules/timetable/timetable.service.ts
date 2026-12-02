import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CopyPeriodsInput,
  SaveClassroomInput,
  SavePeriodInput,
  SaveTimetableEntryInput,
} from '@schoolhub/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { findPlacementClash, periodsOverlap, planPeriodCopy } from './timetable-rules.js';

const entryInclude = {
  class: { select: { id: true, name: true } },
  subject: { select: { id: true, name: true, code: true } },
  subjectStrand: { select: { id: true, name: true } },
  teacher: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      profile: { select: { firstName: true, lastName: true } },
    },
  },
  classroom: { select: { id: true, name: true } },
  timeSlot: true,
} as const;

type EntryRow = Awaited<
  ReturnType<TimetableService['findEntries']>
>[number];

function personName(person: {
  firstName: string | null;
  lastName: string | null;
  profile: { firstName: string; lastName: string } | null;
}) {
  const first = person.firstName ?? person.profile?.firstName ?? '';
  const last = person.lastName ?? person.profile?.lastName ?? '';
  return `${first} ${last}`.trim() || 'Unnamed teacher';
}

@Injectable()
export class TimetableService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- setup ---

  /** Everything the timetable screen needs in one round trip. */
  async getSetup(schoolId: string, academicYearId?: string) {
    const db = this.prisma.client;
    const [years, periods, classrooms, classes, subjects, teachers, classSubjects, departments, subjectTeachers] =
      await Promise.all([
        db.academicYear.findMany({
          where: { schoolId },
          orderBy: { startDate: 'desc' },
          select: { id: true, name: true, isCurrent: true },
        }),
        this.listPeriods(schoolId),
        this.listClassrooms(schoolId),
        db.class.findMany({
          where: { schoolId, deletedAt: null, isActive: true },
          orderBy: [{ order: 'asc' }, { name: 'asc' }],
          select: { id: true, name: true, level: true, academicYearId: true, departmentId: true },
        }),
        db.subject.findMany({
          where: { schoolId, deletedAt: null, isActive: true },
          orderBy: { name: 'asc' },
          select: {
            id: true, name: true, code: true, periodsPerWeek: true,
            strands: {
              where: { isActive: true },
              orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
              select: { id: true, name: true, code: true },
            },
          },
        }),
        db.teacher.findMany({
          where: { schoolId, deletedAt: null, isActive: true },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            profile: { select: { firstName: true, lastName: true } },
          },
        }),
        db.classSubject.findMany({
          where: { class: { schoolId, deletedAt: null }, subject: { deletedAt: null } },
          select: {
            classId: true, subjectId: true, teacherId: true,
            strandAssignments: {
              where: { subjectStrand: { isActive: true } },
              select: { subjectStrandId: true, teacherId: true },
            },
          },
        }),
        db.department.findMany({
          where: { schoolId, isActive: true },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, code: true },
        }),
        db.subjectTeacher.findMany({
          where: { subject: { schoolId, deletedAt: null }, teacher: { deletedAt: null, isActive: true } },
          select: { subjectId: true, teacherId: true },
        }),
      ]);
    const year =
      years.find((row) => row.id === academicYearId) ??
      years.find((row) => row.isCurrent) ??
      null;
    return {
      academicYear: year,
      academicYears: years,
      periods,
      classrooms,
      classes,
      subjects,
      teachers: teachers
        .map((teacher) => ({ id: teacher.id, name: personName(teacher) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      classSubjects,
      subjectTeachers,
      departments,
    };
  }

  // -------------------------------------------------------------- periods ---

  /**
   * Periods are defined per department (lower primary, upper primary, JHS …).
   * `departmentId: null` is the default set used by classes with no department.
   * Omit `departmentId` to list every period in the school.
   */
  listPeriods(schoolId: string, departmentId?: string | null) {
    return this.prisma.client.periodTemplate.findMany({
      where: { schoolId, ...(departmentId === undefined ? {} : { departmentId }) },
      orderBy: [{ sortOrder: 'asc' }, { startTime: 'asc' }],
    });
  }

  async createPeriod(schoolId: string, input: SavePeriodInput) {
    const departmentId = input.departmentId ?? null;
    await this.requireDepartment(schoolId, departmentId);
    await this.assertNoPeriodOverlap(schoolId, departmentId, input);
    const count = await this.prisma.client.periodTemplate.count({
      where: { schoolId, departmentId },
    });
    return this.prisma.client.periodTemplate.create({
      data: {
        schoolId,
        departmentId,
        name: input.name,
        startTime: input.startTime,
        endTime: input.endTime,
        sortOrder: input.sortOrder ?? count,
      },
    });
  }

  async updatePeriod(schoolId: string, id: string, input: SavePeriodInput) {
    const period = await this.requirePeriod(schoolId, id);
    await this.assertNoPeriodOverlap(schoolId, period.departmentId, input, id);
    const timesChanged =
      period.startTime !== input.startTime || period.endTime !== input.endTime;
    if (timesChanged && (await this.countEntriesInPeriod(schoolId, period)) > 0) {
      throw new ConflictException(
        'Lessons are already scheduled in this period. Move or remove them before changing its times.',
      );
    }
    return this.prisma.client.periodTemplate.update({
      where: { id },
      data: {
        name: input.name,
        startTime: input.startTime,
        endTime: input.endTime,
        sortOrder: input.sortOrder,
      },
    });
  }

  async deletePeriod(schoolId: string, id: string) {
    const period = await this.requirePeriod(schoolId, id);
    if ((await this.countEntriesInPeriod(schoolId, period)) > 0) {
      throw new ConflictException(
        'Lessons are scheduled in this period. Remove them before deleting it.',
      );
    }
    await this.prisma.client.periodTemplate.delete({ where: { id } });
    return { success: true };
  }

  /**
   * Copies one department's periods into other departments. Existing periods in
   * a target are never changed or removed; identical or overlapping times are
   * skipped and reported back so the caller can show what happened.
   */
  async copyPeriods(schoolId: string, input: CopyPeriodsInput) {
    const db = this.prisma.client;
    await this.requireDepartment(schoolId, input.fromDepartmentId);
    const targets = [...new Set(input.toDepartmentIds)];
    const targetDepartments = await db.department.findMany({
      where: { schoolId, id: { in: targets } },
      select: { id: true, name: true },
    });
    if (targetDepartments.length !== targets.length) {
      throw new BadRequestException('Choose departments that belong to this school.');
    }
    const source = await this.listPeriods(schoolId, input.fromDepartmentId);
    if (source.length === 0) {
      throw new BadRequestException('The department you are copying from has no periods yet.');
    }

    const results = await db.$transaction(async (tx) => {
      const out: {
        departmentId: string;
        departmentName: string;
        created: number;
        skipped: ReturnType<typeof planPeriodCopy>['skipped'];
      }[] = [];
      for (const department of targetDepartments) {
        const existing = await tx.periodTemplate.findMany({
          where: { schoolId, departmentId: department.id },
        });
        const plan = planPeriodCopy(source, existing);
        if (plan.create.length) {
          await tx.periodTemplate.createMany({
            data: plan.create.map((period) => ({
              schoolId,
              departmentId: department.id,
              name: period.name,
              startTime: period.startTime,
              endTime: period.endTime,
              sortOrder: period.sortOrder,
            })),
          });
        }
        out.push({
          departmentId: department.id,
          departmentName: department.name,
          created: plan.create.length,
          skipped: plan.skipped,
        });
      }
      return out;
    });
    return { results };
  }

  // ----------------------------------------------------------- classrooms ---

  listClassrooms(schoolId: string) {
    return this.prisma.client.classroom.findMany({
      where: { schoolId },
      orderBy: { name: 'asc' },
    });
  }

  async createClassroom(schoolId: string, input: SaveClassroomInput) {
    try {
      return await this.prisma.client.classroom.create({
        data: { schoolId, name: input.name, capacity: input.capacity },
      });
    } catch (error) {
      this.rethrowUnique(error, 'A room with that name already exists.');
    }
  }

  async updateClassroom(schoolId: string, id: string, input: SaveClassroomInput) {
    await this.requireClassroom(schoolId, id);
    try {
      return await this.prisma.client.classroom.update({
        where: { id },
        data: { name: input.name, capacity: input.capacity ?? null },
      });
    } catch (error) {
      this.rethrowUnique(error, 'A room with that name already exists.');
    }
  }

  async deleteClassroom(schoolId: string, id: string) {
    await this.requireClassroom(schoolId, id);
    // Timetable entries keep their lesson; the room is simply cleared (SetNull).
    await this.prisma.client.classroom.delete({ where: { id } });
    return { success: true };
  }

  // -------------------------------------------------------------- entries ---

  /** view: class | teacher | room. Returns flat rows the client lays out in a grid. */
  async getTimetable(
    schoolId: string,
    view: 'class' | 'teacher' | 'room',
    targetId: string,
    academicYearId?: string,
  ) {
    const yearId = await this.resolveYearId(schoolId, academicYearId);
    const entries = await this.findEntries(schoolId, yearId, {
      ...(view === 'class' ? { classId: targetId } : {}),
      ...(view === 'teacher' ? { teacherId: targetId } : {}),
      ...(view === 'room' ? { classroomId: targetId } : {}),
    });
    return { academicYearId: yearId, entries: entries.map((row) => this.toDto(row)) };
  }

  /** The signed-in teacher's own weekly timetable. */
  async getTeacherOwnTimetable(schoolId: string, userId: string, academicYearId?: string) {
    const teacher = await this.prisma.client.teacher.findFirst({
      where: { schoolId, deletedAt: null, profile: { userId } },
      select: { id: true },
    });
    if (!teacher) {
      throw new NotFoundException('No teacher record is linked to your account.');
    }
    return {
      teacherId: teacher.id,
      ...(await this.getTimetable(schoolId, 'teacher', teacher.id, academicYearId)),
    };
  }

  /** The signed-in student's class timetable for the current academic term. */
  async getStudentOwnTimetable(schoolId: string, userId: string) {
    const db = this.prisma.client;
    const student = await db.student.findFirst({
      where: { schoolId, deletedAt: null, profile: { userId } },
      select: { id: true },
    });
    if (!student) {
      throw new NotFoundException('No student record is linked to your account.');
    }

    const enrollment = await db.enrollment.findFirst({
      where: {
        studentId: student.id,
        status: 'ACTIVE',
        term: { isCurrent: true, academicYear: { isCurrent: true, schoolId } },
        class: { schoolId, deletedAt: null },
      },
      orderBy: { enrolledAt: 'desc' },
      select: {
        classId: true,
        class: { select: { id: true, name: true, level: true } },
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
      },
    });

    if (!enrollment) {
      return { class: null, academicYear: null, term: null, entries: [] };
    }

    const entries = await this.findEntries(schoolId, enrollment.academicYear.id, {
      classId: enrollment.classId,
    });
    return {
      class: enrollment.class,
      academicYear: enrollment.academicYear,
      term: enrollment.term,
      entries: entries.map((row) => this.toDto(row)),
    };
  }

  async saveEntry(
    schoolId: string,
    input: SaveTimetableEntryInput,
    options: { entryId?: string; academicYearId?: string },
  ) {
    const db = this.prisma.client;
    const yearId = await this.resolveYearId(schoolId, options.academicYearId);
    const existing = options.entryId
      ? await db.timetableEntry.findFirst({
          where: { id: options.entryId, schoolId },
        })
      : null;
    if (options.entryId && !existing) throw new NotFoundException('Lesson not found.');

    const [klass, period] = await Promise.all([
      db.class.findFirst({
        where: { id: input.classId, schoolId, deletedAt: null },
        select: { id: true, name: true, departmentId: true, academicYearId: true },
      }),
      this.requirePeriod(schoolId, input.periodId),
    ]);
    if (!klass) throw new BadRequestException('Choose a class that belongs to this school.');
    if (klass.academicYearId && klass.academicYearId !== yearId) {
      throw new BadRequestException('This class belongs to a different academic year.');
    }
    if ((period.departmentId ?? null) !== (klass.departmentId ?? null)) {
      throw new BadRequestException("This period belongs to a different department than the class.");
    }

    let subjectId: string | null = null;
    let subjectStrandId: string | null = null;
    let teacherId: string | null = null;
    let classroomId: string | null = null;
    if (input.type === 'LESSON') {
      const subject = await db.subject.findFirst({
        where: { id: input.subjectId, schoolId, deletedAt: null, isActive: true },
        select: {
          id: true,
          strands: { where: { isActive: true }, select: { id: true, teacherId: true } },
        },
      });
      if (!subject) throw new BadRequestException('Choose an active subject from this school.');
      subjectId = subject.id;
      const offering = await db.classSubject.findUnique({
        where: { classId_subjectId: { classId: klass.id, subjectId: subject.id } },
        select: { teacherId: true },
      });
      if (!offering) {
        throw new BadRequestException(`${klass.name} does not study this subject. Add the subject to the class first.`);
      }
      if (subject.strands.length > 0) {
        if (!input.subjectStrandId) {
          throw new BadRequestException('Choose the teaching area for this lesson.');
        }
        const assignment = await db.classSubjectStrandAssignment.findFirst({
          where: {
            subjectStrandId: input.subjectStrandId,
            classSubject: { classId: klass.id, subjectId: subject.id },
            subjectStrand: { subjectId: subject.id, isActive: true },
          },
          select: { teacherId: true },
        });
        const area = subject.strands.find((strand) => strand.id === input.subjectStrandId);
        const assignedTeacherId = assignment?.teacherId ?? area?.teacherId ?? null;
        if (!assignedTeacherId) {
          throw new BadRequestException('This teaching area has no teacher assigned to the selected class.');
        }
        if (input.teacherId && input.teacherId !== assignedTeacherId) {
          throw new BadRequestException('The timetable teacher must match the teacher assigned to this teaching area.');
        }
        subjectStrandId = input.subjectStrandId;
        teacherId = assignedTeacherId;
      } else {
        if (input.subjectStrandId) {
          throw new BadRequestException('This subject does not have teaching areas configured.');
        }
        teacherId = await this.resolveLessonTeacher(
          schoolId,
          subject.id,
          offering.teacherId,
          input.teacherId,
        );
      }
    } else if (input.subjectId) {
      const subject = await db.subject.findFirst({
        where: { id: input.subjectId, schoolId, deletedAt: null },
        select: { id: true },
      });
      subjectId = subject?.id ?? null;
    }
    if (input.type !== 'LESSON') {
      subjectStrandId = null;
    }
    if (input.type !== 'BREAK' && input.classroomId) {
      classroomId = await this.requireClassroom(schoolId, input.classroomId).then((room) => room.id);
    }

    const slot = await this.ensureTimeSlot(schoolId, input.dayOfWeek, period);
    // Departments have their own periods, so the same teacher or room can be
    // double-booked by slots that overlap in clock time without sharing a slot id.
    const dayEntries = await db.timetableEntry.findMany({
      where: { schoolId, academicYearId: yearId, timeSlot: { dayOfWeek: input.dayOfWeek } },
      include: {
        class: { select: { name: true } },
        timeSlot: { select: { startTime: true, endTime: true } },
      },
    });
    const sameSlot = dayEntries.filter((row) => periodsOverlap(row.timeSlot, period));
    const clash = findPlacementClash(
      sameSlot.map((row) => ({
        id: row.id,
        classId: row.classId,
        className: row.class?.name ?? null,
        teacherId: row.teacherId,
        classroomId: row.classroomId,
        type: row.type,
      })),
      {
        id: existing?.id,
        classId: klass.id,
        teacherId,
        classroomId,
        type: input.type,
      },
    );
    if (clash) throw new ConflictException(clash);

    const data = {
      schoolId,
      classId: klass.id,
      type: input.type,
      label: input.label || null,
      subjectId,
      subjectStrandId,
      teacherId: input.type === 'BREAK' ? null : teacherId,
      classroomId,
      timeSlotId: slot.id,
      academicYearId: yearId,
    };
    let saved;
    try {
      saved = existing
        ? await db.timetableEntry.update({ where: { id: existing.id }, data })
        : await db.timetableEntry.create({ data });
    } catch (error) {
      this.rethrowUnique(error, 'Another lesson was just saved in that period. Refresh and try again.');
    }
    const full = await this.findEntries(schoolId, yearId, { id: saved.id });
    return this.toDto(full[0]!);
  }

  async deleteEntry(schoolId: string, id: string) {
    const result = await this.prisma.client.timetableEntry.deleteMany({
      where: { id, schoolId },
    });
    if (!result.count) throw new NotFoundException('Lesson not found.');
    return { success: true };
  }

  // -------------------------------------------------------------- helpers ---

  private findEntries(
    schoolId: string,
    academicYearId: string,
    where: { id?: string; classId?: string; teacherId?: string; classroomId?: string },
  ) {
    return this.prisma.client.timetableEntry.findMany({
      where: { schoolId, academicYearId, ...where },
      include: entryInclude,
      orderBy: [{ timeSlot: { startTime: 'asc' } }],
    });
  }

  private toDto(row: EntryRow) {
    return {
      id: row.id,
      type: row.type,
      label: row.label,
      dayOfWeek: row.timeSlot.dayOfWeek,
      startTime: row.timeSlot.startTime,
      endTime: row.timeSlot.endTime,
      class: row.class,
      subject: row.subject,
      subjectStrand: row.subjectStrand,
      teacher: row.teacher ? { id: row.teacher.id, name: personName(row.teacher) } : null,
      classroom: row.classroom,
    };
  }

  /** The academic year a timetable call applies to: the one asked for, else the current one. */
  async resolveYearId(schoolId: string, academicYearId?: string) {
    const year = await this.prisma.client.academicYear.findFirst({
      where: academicYearId ? { id: academicYearId, schoolId } : { schoolId, isCurrent: true },
      select: { id: true },
    });
    if (!year) {
      throw new BadRequestException(
        'Set up a current academic year before building the timetable.',
      );
    }
    return year.id;
  }

  private async ensureTimeSlot(
    schoolId: string,
    dayOfWeek: SaveTimetableEntryInput['dayOfWeek'],
    period: { name: string; startTime: string; endTime: string; departmentId: string | null },
  ) {
    const db = this.prisma.client;
    const found = await db.timeSlot.findFirst({
      where: {
        schoolId,
        departmentId: period.departmentId,
        dayOfWeek,
        startTime: period.startTime,
        endTime: period.endTime,
      },
    });
    return (
      found ??
      db.timeSlot.create({
        data: {
          schoolId,
          departmentId: period.departmentId,
          dayOfWeek,
          startTime: period.startTime,
          endTime: period.endTime,
          label: period.name,
        },
      })
    );
  }

  /**
   * The teacher for a non-strand lesson. The teacher assigned to the subject in
   * this class always wins; an explicit choice must match it. With no class
   * assignment, the teacher must be qualified for the subject, and a subject with
   * exactly one qualified teacher is filled in automatically.
   */
  private async resolveLessonTeacher(
    schoolId: string,
    subjectId: string,
    assignedTeacherId: string | null,
    requestedTeacherId: string | undefined,
  ) {
    const db = this.prisma.client;
    if (assignedTeacherId && requestedTeacherId && requestedTeacherId !== assignedTeacherId) {
      throw new BadRequestException(
        'This class already has a teacher assigned for the subject. Change it on the Subjects page to use someone else.',
      );
    }
    if (assignedTeacherId) return assignedTeacherId;
    if (requestedTeacherId) {
      const teacherId = await this.requireTeacher(schoolId, requestedTeacherId);
      const qualified = await db.subjectTeacher.findUnique({
        where: { subjectId_teacherId: { subjectId, teacherId } },
        select: { id: true },
      });
      if (!qualified) {
        throw new BadRequestException('That teacher is not assigned to this subject.');
      }
      return teacherId;
    }
    const qualified = await db.subjectTeacher.findMany({
      where: { subjectId, teacher: { isActive: true, deletedAt: null } },
      select: { teacherId: true },
      take: 2,
    });
    return qualified.length === 1 ? qualified[0]!.teacherId : null;
  }

  private async requireTeacher(schoolId: string, id: string) {
    const teacher = await this.prisma.client.teacher.findFirst({
      where: { id, schoolId, deletedAt: null, isActive: true },
      select: { id: true },
    });
    if (!teacher) throw new BadRequestException('Choose an active teacher from this school.');
    return teacher.id;
  }

  private async requirePeriod(schoolId: string, id: string) {
    const period = await this.prisma.client.periodTemplate.findFirst({
      where: { id, schoolId },
    });
    if (!period) throw new NotFoundException('Period not found.');
    return period;
  }

  private async requireDepartment(schoolId: string, id: string | null) {
    if (id === null) return;
    const department = await this.prisma.client.department.findFirst({
      where: { id, schoolId },
      select: { id: true },
    });
    if (!department) throw new BadRequestException('Choose a department that belongs to this school.');
  }

  private async requireClassroom(schoolId: string, id: string) {
    const room = await this.prisma.client.classroom.findFirst({ where: { id, schoolId } });
    if (!room) throw new NotFoundException('Room not found.');
    return room;
  }

  private countEntriesInPeriod(
    schoolId: string,
    period: { startTime: string; endTime: string; departmentId: string | null },
  ) {
    return this.prisma.client.timetableEntry.count({
      where: {
        schoolId,
        timeSlot: {
          departmentId: period.departmentId,
          startTime: period.startTime,
          endTime: period.endTime,
        },
      },
    });
  }

  private async assertNoPeriodOverlap(
    schoolId: string,
    departmentId: string | null,
    input: { startTime: string; endTime: string },
    exceptId?: string,
  ) {
    const others = await this.prisma.client.periodTemplate.findMany({
      where: { schoolId, departmentId, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    });
    const clash = others.find((other) => periodsOverlap(other, input));
    if (clash) {
      throw new BadRequestException(
        `These times overlap ${clash.name} (${clash.startTime}–${clash.endTime}).`,
      );
    }
  }

  private rethrowUnique(error: unknown, message: string): never {
    if ((error as { code?: string })?.code === 'P2002') {
      throw new ConflictException(message);
    }
    throw error;
  }

  /** The current class timetable for a child linked to the authenticated guardian. */
  async getGuardianWardTimetable(schoolId: string, userId: string, studentId: string) {
    const db = this.prisma.client;
    const guardian = await db.guardian.findFirst({
      where: { schoolId, deletedAt: null, isActive: true, profile: { userId } },
      select: { id: true },
    });
    if (!guardian) throw new NotFoundException('Guardian record not found');
    const link = await db.guardianStudent.findFirst({
      where: { guardianId: guardian.id, studentId, student: { schoolId, deletedAt: null } },
      select: { id: true },
    });
    if (!link) throw new NotFoundException('Student not found');

    const enrollment = await db.enrollment.findFirst({
      where: {
        studentId, status: 'ACTIVE',
        term: { isCurrent: true, academicYear: { isCurrent: true, schoolId } },
        class: { schoolId, deletedAt: null },
      },
      orderBy: { enrolledAt: 'desc' },
      select: {
        classId: true,
        class: { select: { id: true, name: true, level: true } },
        academicYear: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
      },
    });
    if (!enrollment) return { class: null, academicYear: null, term: null, entries: [] };
    const entries = await this.findEntries(schoolId, enrollment.academicYear.id, { classId: enrollment.classId });
    return {
      class: enrollment.class,
      academicYear: enrollment.academicYear,
      term: enrollment.term,
      entries: entries.map((row) => this.toDto(row)),
    };
  }

}
