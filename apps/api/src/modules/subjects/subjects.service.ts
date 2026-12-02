import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  SaveSubjectInput,
  SetSubjectClassesInput,
  SetSubjectTeachersInput,
  SetSubjectStrandsInput,
  SetSubjectTeachingTeamInput,
} from "@schoolhub/shared";
import { findUnqualifiedTeachers } from "./subject-assignments.js";
import { periodsOverlap } from "../timetable/timetable-rules.js";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service.js";

const teacherSelect = {
  id: true,
  firstName: true,
  lastName: true,
  profile: { select: { firstName: true, lastName: true } },
} as const;

function teacherName(teacher: {
  firstName: string | null;
  lastName: string | null;
  profile: { firstName: string; lastName: string } | null;
}) {
  const first = teacher.firstName ?? teacher.profile?.firstName ?? "";
  const last = teacher.lastName ?? teacher.profile?.lastName ?? "";
  return `${first} ${last}`.trim() || "Unnamed teacher";
}

@Injectable()
export class SubjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(schoolId: string, includeInactive: boolean) {
    const subjects = await this.prisma.client.subject.findMany({
      where: { schoolId, deletedAt: null, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: { name: "asc" },
      include: {
        classSubjects: {
          where: { class: { schoolId, deletedAt: null } },
          include: {
            class: { select: { id: true, name: true, level: true } },
            teacher: { select: teacherSelect },
          },
          orderBy: { class: { name: "asc" } },
        },
        teachers: { include: { teacher: { select: teacherSelect } } },
        strands: {
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          include: {
            teacher: { select: teacherSelect },
            classAssignments: {
              where: {
                classSubject: {
                  class: { schoolId, deletedAt: null },
                },
              },
              include: {
                teacher: { select: teacherSelect },
                classSubject: {
                  include: { class: { select: { id: true, name: true, level: true } } },
                },
              },
            },
          },
        },
      },
    });
    return subjects.map(({ classSubjects, teachers, strands, ...subject }) => ({
      ...subject,
      classes: classSubjects.map((row) => ({
        classId: row.class.id,
        className: row.class.name,
        level: row.class.level,
        isCompulsory: row.isCompulsory,
        teacherId: row.teacherId,
        teacherName: row.teacher ? teacherName(row.teacher) : null,
      })),
      teachers: teachers.map((row) => ({
        id: row.teacher.id,
        name: teacherName(row.teacher),
      })),
      strands: strands.map(({ classAssignments, teacher, ...strand }) => ({
        ...strand,
        teacherId: strand.teacherId,
        teacherName: teacher ? teacherName(teacher) : null,
        assignments: classAssignments.map((row) => ({
          classId: row.classSubject.class.id,
          className: row.classSubject.class.name,
          teacherId: row.teacher.id,
          teacherName: teacherName(row.teacher),
        })),
      })),
    }));
  }

  async create(schoolId: string, input: SaveSubjectInput) {
    await this.ensureCodeFree(schoolId, input.code);
    return this.prisma.client.subject.create({
      data: {
        schoolId,
        name: input.name,
        code: input.code,
        description: input.description || null,
        periodsPerWeek: input.periodsPerWeek,
        isActive: input.isActive ?? true,
      },
    });
  }

  async update(schoolId: string, id: string, input: SaveSubjectInput) {
    await this.require(schoolId, id);
    await this.ensureCodeFree(schoolId, input.code, id);
    return this.prisma.client.subject.update({
      where: { id },
      data: {
        name: input.name,
        code: input.code,
        description: input.description || null,
        periodsPerWeek: input.periodsPerWeek,
        isActive: input.isActive,
      },
    });
  }

  async remove(schoolId: string, id: string) {
    const subject = await this.require(schoolId, id);
    const [scores, timetable] = await Promise.all([
      this.prisma.client.assessmentScore.count({ where: { subjectId: id } }),
      this.prisma.client.timetableEntry.count({ where: { subjectId: id } }),
    ]);
    if (scores > 0) {
      throw new ConflictException(
        "This subject has recorded scores, so it cannot be deleted. Deactivate it instead to keep the history.",
      );
    }
    if (timetable > 0) {
      throw new ConflictException(
        "This subject is on the timetable. Remove its lessons first, or deactivate it instead.",
      );
    }
    await this.prisma.client.$transaction([
      this.prisma.client.classSubject.deleteMany({ where: { subjectId: id } }),
      this.prisma.client.subjectTeacher.deleteMany({ where: { subjectId: id } }),
      // Soft delete; the suffix frees the code for reuse (code is unique per school).
      this.prisma.client.subject.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          isActive: false,
          code: `${subject.code}~${Date.now()}`,
        },
      }),
    ]);
    return { success: true };
  }

  /** Replace the set of classes that study this subject (and their teachers). */
  async setClasses(schoolId: string, id: string, input: SetSubjectClassesInput) {
    await this.require(schoolId, id);
    const classIds = input.assignments.map((row) => row.classId);
    if (new Set(classIds).size !== classIds.length) {
      throw new BadRequestException("A class can only be listed once.");
    }
    const [classes, teacherCount] = await Promise.all([
      this.prisma.client.class.count({
        where: { id: { in: classIds }, schoolId, deletedAt: null },
      }),
      this.countTeachers(
        schoolId,
        input.assignments.flatMap((row) => (row.teacherId ? [row.teacherId] : [])),
      ),
    ]);
    if (classes !== classIds.length) {
      throw new BadRequestException("Choose classes that belong to this school.");
    }
    if (teacherCount.expected !== teacherCount.found) {
      throw new BadRequestException("Choose active teachers that belong to this school.");
    }

    // Only teachers assigned to this subject can be put in charge of it in a class.
    const [qualified, current] = await Promise.all([
      this.prisma.client.subjectTeacher.findMany({ where: { subjectId: id }, select: { teacherId: true } }),
      this.prisma.client.classSubject.findMany({ where: { subjectId: id }, select: { classId: true, teacherId: true } }),
    ]);
    const unqualified = findUnqualifiedTeachers(
      input.assignments,
      new Set(qualified.map((row) => row.teacherId)),
      new Map(current.map((row) => [row.classId, row.teacherId])),
    );
    if (unqualified.length) {
      throw new BadRequestException(
        "Only teachers assigned to this subject can teach it in a class. Assign them to the subject first.",
      );
    }

    const removed = await this.prisma.client.classSubject.findMany({
      where: { subjectId: id, classId: { notIn: classIds } },
      select: { classId: true, class: { select: { name: true } } },
    });
    if (removed.length) {
      const scheduled = await this.prisma.client.timetableEntry.findMany({
        where: { subjectId: id, classId: { in: removed.map((row) => row.classId) } },
        select: { class: { select: { name: true } } },
        distinct: ["classId"],
      });
      if (scheduled.length) {
        throw new ConflictException(
          `Remove this subject from the timetable of ${scheduled
            .map((row) => row.class?.name)
            .join(", ")} before unassigning it.`,
        );
      }
    }

    await this.prisma.client.$transaction(async (tx) => {
      await tx.classSubject.deleteMany({
        where: { subjectId: id, classId: { notIn: classIds } },
      });
      for (const row of input.assignments) {
        await tx.classSubject.upsert({
          where: { classId_subjectId: { classId: row.classId, subjectId: id } },
          create: {
            classId: row.classId,
            subjectId: id,
            teacherId: row.teacherId ?? null,
            isCompulsory: row.isCompulsory,
          },
          update: { teacherId: row.teacherId ?? null, isCompulsory: row.isCompulsory },
        });
      }
      // Lessons already on the timetable keep a copy of the teacher; keep it in step.
      await this.syncTimetableTeachers(
        tx,
        schoolId,
        id,
        input.assignments.map((row) => ({
          classId: row.classId,
          subjectStrandId: null,
          teacherId: row.teacherId ?? null,
        })),
      );
    });
    return this.list(schoolId, true).then((all) => all.find((s) => s.id === id));
  }

  /** Save qualified teachers, area owners and optional class overrides as one atomic teaching-team change. */
  async setTeachingTeam(schoolId: string, id: string, input: SetSubjectTeachingTeamInput) {
    await this.require(schoolId, id);
    const strandNames = new Set<string>();
    for (const strand of input.strands) {
      const name = strand.name.toLocaleLowerCase();
      if (strandNames.has(name)) throw new BadRequestException("Teaching-area names must be unique within a subject.");
      strandNames.add(name);
      const classes = new Set(strand.assignments.map((row) => row.classId));
      if (classes.size !== strand.assignments.length) throw new BadRequestException(`A class can only have one teacher for ${strand.name}.`);
    }
    const requestedIds = input.strands.flatMap((strand) => strand.id ? [strand.id] : []);
    const existing = requestedIds.length
      ? await this.prisma.client.subjectStrand.findMany({
          where: { id: { in: requestedIds }, subjectId: id },
          select: { id: true, isActive: true, contributionPercent: true },
        })
      : [];
    if (existing.length !== new Set(requestedIds).size) {
      throw new BadRequestException("A selected teaching area does not belong to this subject.");
    }

    const teacherIds = [...new Set([...input.teacherIds, ...input.strands.flatMap((strand) => [strand.teacherId, ...strand.assignments.map((row) => row.teacherId)].filter((value): value is string => Boolean(value)))])];
    const activeStrands = input.strands.filter((strand) => strand.isActive);
    const weights = activeStrands.map((strand) => strand.contributionPercent);
    if (activeStrands.length && Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 100) > 0.01) {
      throw new BadRequestException("Active teaching-area contributions must add up to 100%.");
    }
    const [teacherCount, allOfferings, assignedClass, timetabled] = await Promise.all([
      this.countTeachers(schoolId, teacherIds),
      this.prisma.client.classSubject.findMany({
        where: { subjectId: id, class: { schoolId, deletedAt: null } },
        select: { id: true, classId: true },
      }),
      this.prisma.client.classSubject.findFirst({
        where: { subjectId: id, teacherId: input.teacherIds.length ? { not: null, notIn: input.teacherIds } : { not: null } },
        select: { class: { select: { name: true } } },
      }),
      this.prisma.client.timetableEntry.findFirst({
        where: { subjectId: id, teacherId: input.teacherIds.length ? { not: null, notIn: input.teacherIds } : { not: null } },
        select: { class: { select: { name: true } } },
      }),
    ]);
    const existingMarks = existing.length ? await this.prisma.client.assessmentScore.findFirst({
      where: { subjectId: id, template: { components: { some: { subjectStrandId: { in: existing.map((strand) => strand.id) } } } } },
      select: { id: true },
    }) : null;
    if (existingMarks) {
      const currentById = new Map(existing.map((strand) => [strand.id, strand]));
      const changesMarkedRule = input.strands.some((strand) => {
        const current = strand.id ? currentById.get(strand.id) : null;
        return current && (current.isActive !== strand.isActive || Number(current.contributionPercent) !== strand.contributionPercent);
      });
      if (changesMarkedRule) throw new ConflictException("Teaching-area activity and contribution weights are locked after marks are recorded. Create a new assessment setup for a future term to change them.");
    }
    const disabledAreaIds = input.strands.filter((strand) => strand.id && !strand.isActive && existing.some((row) => row.id === strand.id && row.isActive)).map((strand) => strand.id!);
    const scheduledDisabledArea = disabledAreaIds.length ? await this.prisma.client.timetableEntry.findFirst({
      where: { subjectId: id, subjectStrandId: { in: disabledAreaIds }, type: "LESSON" },
      select: { class: { select: { name: true } } },
    }) : null;
    if (scheduledDisabledArea) throw new ConflictException(`Remove this teaching area from the timetable${scheduledDisabledArea.class ? ` in ${scheduledDisabledArea.class.name}` : ""} before deactivating it.`);
    if (teacherCount.expected !== teacherCount.found) {
      throw new BadRequestException("Choose active teachers that belong to this school.");
    }
    if (assignedClass) throw new ConflictException(`A removed teacher is still assigned to ${assignedClass.class.name} for this subject. Reassign that class first.`);
    if (timetabled) throw new ConflictException(`A removed teacher still has lessons for this subject${timetabled.class ? ` (${timetabled.class.name})` : ""}. Reassign or remove those lessons first.`);
    for (const strand of activeStrands) {
      if (allOfferings.length && !strand.teacherId) {
        throw new BadRequestException(`Choose one teacher responsible for ${strand.name} across the subject's classes.`);
      }
      if (strand.teacherId && !input.teacherIds.includes(strand.teacherId)) throw new BadRequestException(`Add the ${strand.name} teacher to the teaching team.`);
      if (strand.assignments.some((assignment) => !input.teacherIds.includes(assignment.teacherId))) throw new BadRequestException(`Add each ${strand.name} class-override teacher to the teaching team.`);
      const offeredIds = new Set(allOfferings.map((row) => row.classId));
      if (strand.assignments.some((assignment) => !offeredIds.has(assignment.classId))) throw new BadRequestException("Class overrides can only be set for classes that take this subject.");
      if (strand.assignments.some((assignment) => assignment.teacherId === strand.teacherId)) throw new BadRequestException(`Remove redundant class overrides for ${strand.name}; the area teacher already applies to every class.`);
    }

    await this.prisma.client.$transaction(async (tx) => {
      await tx.subjectTeacher.deleteMany({ where: { subjectId: id, ...(input.teacherIds.length ? { teacherId: { notIn: input.teacherIds } } : {}) } });
      if (input.teacherIds.length) await tx.subjectTeacher.createMany({ data: input.teacherIds.map((teacherId) => ({ subjectId: id, teacherId })), skipDuplicates: true });
      const timetableChanges: { classId: string; subjectStrandId: string; teacherId: string }[] = [];
      for (const strand of input.strands) {
        const values = {
          name: strand.name,
          code: strand.code || null,
          description: strand.description || null,
          sortOrder: strand.sortOrder,
          teacherId: strand.teacherId,
          contributionPercent: new Prisma.Decimal(strand.contributionPercent),
          isActive: strand.isActive,
        };
        const saved = strand.id
          ? await tx.subjectStrand.update({ where: { id: strand.id }, data: values, select: { id: true } })
          : await tx.subjectStrand.create({ data: { subjectId: id, ...values }, select: { id: true } });
        await tx.classSubjectStrandAssignment.deleteMany({ where: { subjectStrandId: saved.id } });
        const assignments = strand.assignments.map((row) => ({
          classSubjectId: allOfferings.find((item) => item.classId === row.classId)!.id,
          subjectStrandId: saved.id,
          teacherId: row.teacherId,
        }));
        if (assignments.length) {
          await tx.classSubjectStrandAssignment.createMany({ data: assignments });
        }
        for (const offering of allOfferings) {
          const teacherId = strand.assignments.find((override) => override.classId === offering.classId)?.teacherId ?? strand.teacherId ?? null;
          if (teacherId) timetableChanges.push({ classId: offering.classId, subjectStrandId: saved.id, teacherId });
        }
      }
      await this.syncTimetableTeachers(tx, schoolId, id, timetableChanges);
    });
    return this.list(schoolId, true).then((all) => all.find((subject) => subject.id === id));
  }

  async setStrands(schoolId: string, id: string, input: SetSubjectStrandsInput) {
    const current = await this.prisma.client.subjectTeacher.findMany({ where: { subjectId: id }, select: { teacherId: true } });
    const teacherIds = [...new Set([...current.map((row) => row.teacherId), ...input.strands.flatMap((strand) => [strand.teacherId, ...strand.assignments.map((row) => row.teacherId)].filter((value): value is string => Boolean(value)))])];
    return this.setTeachingTeam(schoolId, id, { ...input, teacherIds });
  }

  /** Replace the set of teachers qualified to teach this subject. */
  async setTeachers(schoolId: string, id: string, input: SetSubjectTeachersInput) {
    await this.require(schoolId, id);
    const unique = [...new Set(input.teacherIds)];
    const check = await this.countTeachers(schoolId, unique);
    if (check.expected !== check.found) {
      throw new BadRequestException("Choose active teachers that belong to this school.");
    }
    const assignedStrandTeacher = await this.prisma.client.classSubjectStrandAssignment.findFirst({
      where: { subjectStrand: { subjectId: id }, ...(unique.length ? { teacherId: { notIn: unique } } : {}) },
      select: { id: true },
    });
    const globalStrandTeacher = await this.prisma.client.subjectStrand.findFirst({ where: { subjectId: id, teacherId: unique.length ? { notIn: unique } : { not: null } }, select: { id: true, name: true } });
    if (assignedStrandTeacher || globalStrandTeacher) {
      throw new ConflictException("A teacher is still assigned to a teaching area. Reassign that area before removing the teacher from this subject.");
    }
    const assignedClass = await this.prisma.client.classSubject.findFirst({
      where: { subjectId: id, AND: [{ teacherId: { not: null } }, { teacherId: { notIn: unique } }] },
      select: { class: { select: { name: true } } },
    });
    if (assignedClass) {
      throw new ConflictException(
        `A removed teacher is still assigned to ${assignedClass.class.name} for this subject. Reassign that class first.`,
      );
    }
    const timetabled = await this.prisma.client.timetableEntry.findFirst({
      where: { subjectId: id, AND: [{ teacherId: { not: null } }, { teacherId: { notIn: unique } }] },
      select: { class: { select: { name: true } } },
    });
    if (timetabled) {
      throw new ConflictException(
        `A removed teacher still has lessons for this subject on the timetable${timetabled.class ? ` (${timetabled.class.name})` : ""}. Reassign or remove those lessons first.`,
      );
    }
    await this.prisma.client.$transaction([
      this.prisma.client.subjectTeacher.deleteMany({
        where: { subjectId: id, teacherId: { notIn: unique } },
      }),
      this.prisma.client.subjectTeacher.createMany({
        data: unique.map((teacherId) => ({ subjectId: id, teacherId })),
        skipDuplicates: true,
      }),
    ]);
    return this.list(schoolId, true).then((all) => all.find((s) => s.id === id));
  }

  /**
   * Timetable lessons store the teacher they were scheduled with. When the class
   * or teaching-area assignment changes, move those lessons to the new teacher,
   * refusing the whole change if that would double-book the teacher.
   */
  private async syncTimetableTeachers(
    tx: Prisma.TransactionClient,
    schoolId: string,
    subjectId: string,
    changes: { classId: string; subjectStrandId: string | null; teacherId: string | null }[],
  ) {
    if (!changes.length) return;
    const assignments = new Map(
      changes.map(({ classId, subjectStrandId, teacherId }) => [`${classId}|${subjectStrandId ?? ""}`, teacherId]),
    );
    const lessons = await tx.timetableEntry.findMany({
      where: {
        schoolId,
        subjectId,
        type: "LESSON",
        classId: { in: [...new Set(changes.map(({ classId }) => classId))] },
      },
      include: { timeSlot: true, class: { select: { name: true } } },
    });
    const lessonsByTeacher = new Map<string | null, typeof lessons>();
    const movingIds: string[] = [];
    for (const lesson of lessons) {
      const teacherId = assignments.get(`${lesson.classId}|${lesson.subjectStrandId ?? ""}`);
      if (teacherId === undefined || teacherId === lesson.teacherId) continue;
      const group = lessonsByTeacher.get(teacherId) ?? [];
      group.push(lesson);
      lessonsByTeacher.set(teacherId, group);
      movingIds.push(lesson.id);
    }
    if (!movingIds.length) return;

    const teacherIds = [...lessonsByTeacher.keys()].filter((id) => id !== null);
    if (teacherIds.length) {
      // Ignore old bookings for lessons moving in this batch, then check their new bookings together.
      const booked = await tx.timetableEntry.findMany({
        where: {
          schoolId,
          teacherId: { in: teacherIds },
          academicYearId: { in: [...new Set(lessons.map(({ academicYearId }) => academicYearId))] },
          id: { notIn: movingIds },
        },
        include: { timeSlot: true, class: { select: { name: true } } },
      });
      const bookingsBySlot = new Map<string, typeof booked>();
      const slotKey = (teacherId: string, entry: (typeof booked)[number]) =>
        `${teacherId}|${entry.academicYearId}|${entry.timeSlot.dayOfWeek}`;
      for (const entry of booked) {
        const key = slotKey(entry.teacherId!, entry);
        const bookings = bookingsBySlot.get(key) ?? [];
        bookings.push(entry);
        bookingsBySlot.set(key, bookings);
      }
      for (const teacherId of teacherIds) {
        for (const entry of lessonsByTeacher.get(teacherId) ?? []) {
          const key = slotKey(teacherId, entry);
          const bookings = bookingsBySlot.get(key) ?? [];
          const clash = bookings.find((other) => periodsOverlap(other.timeSlot, entry.timeSlot));
          if (clash) {
            throw new ConflictException(
              `That teacher already teaches ${clash.class?.name ?? "another class"} on the timetable at the same time as this subject's lessons. Resolve the clash first.`,
            );
          }
          bookings.push(entry);
          bookingsBySlot.set(key, bookings);
        }
      }
    }

    for (const [teacherId, entries] of lessonsByTeacher) {
      await tx.timetableEntry.updateMany({
        where: { schoolId, id: { in: entries.map(({ id }) => id) } },
        data: { teacherId },
      });
    }
  }

  private async countTeachers(schoolId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return { expected: 0, found: 0 };
    const found = await this.prisma.client.teacher.count({
      where: { id: { in: unique }, schoolId, deletedAt: null, isActive: true },
    });
    return { expected: unique.length, found };
  }

  private async require(schoolId: string, id: string) {
    const subject = await this.prisma.client.subject.findFirst({
      where: { id, schoolId, deletedAt: null },
    });
    if (!subject) throw new NotFoundException("Subject not found.");
    return subject;
  }

  private async ensureCodeFree(schoolId: string, code: string, exceptId?: string) {
    const clash = await this.prisma.client.subject.findFirst({
      where: { schoolId, code, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ConflictException(`The subject code ${code} is already in use.`);
  }
}
