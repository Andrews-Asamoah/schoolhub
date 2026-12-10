import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  formatPersonName,
  type ExamIssue, type ExamScheduleInput, type ExamSessionInput, type InvigilatorRosterInput, type UpdateExamScheduleInput, type UpdateExamSessionInput,
} from "@schoolhub/shared";
import { TeacherScopeService } from "../../common/scope/teacher-scope.service.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { findClashes, findIssues, requiredInvigilators, type Names, type SessionFacts } from "./exam-rules.js";

type Db = Prisma.TransactionClient | PrismaService["client"];
export interface ExamActor {
  id: string;
  role: string | undefined;
}

const asDay = (value: string) => new Date(`${value}T00:00:00.000Z`);
const isoDay = (value: Date) => value.toISOString().slice(0, 10);
const todayIso = () => isoDay(new Date());
const asJson = (value: unknown) => value as Prisma.InputJsonValue;
const CLASH_KINDS = new Set(["CLASS_CLASH", "VENUE_CLASH", "TEACHER_CLASH"]);

const sessionInclude = {
  subject: { select: { name: true } },
  venue: { select: { id: true, name: true, capacity: true } },
  classes: { select: { classId: true, class: { select: { name: true } } } },
  invigilators: { select: { id: true, teacherId: true, role: true, teacher: { select: { firstName: true, lastName: true, profile: { select: { firstName: true, lastName: true } } } } } },
} satisfies Prisma.ExamSessionInclude;
type LoadedSession = Prisma.ExamSessionGetPayload<{ include: typeof sessionInclude }>;

const teacherName = (teacher: LoadedSession["invigilators"][number]["teacher"]) =>
  teacher.profile ? formatPersonName(teacher.profile) : `${teacher.firstName ?? ""} ${teacher.lastName ?? ""}`.trim();

@Injectable()
export class ExamTimetableService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  private async lock(tx: Prisma.TransactionClient, schoolId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${schoolId}), hashtext('exam-timetable'))`;
  }

  private audit(tx: Prisma.TransactionClient, schoolId: string, actorId: string, entityId: string, event: string, detail?: unknown) {
    return tx.auditLog.create({ data: { schoolId, userId: actorId, action: "UPDATE", entityType: "EXAMS", entityId, newValues: asJson({ event, ...(detail ? { detail } : {}) }) } });
  }

  // ---------------------------------------------------------------- facts for the rules

  /** Pupils enrolled per class in a term: the candidates a paper for that class will have. */
  private async candidatesByClass(db: Db, termId: string) {
    const rows = await db.enrollment.groupBy({ by: ["classId"], where: { termId, status: "ACTIVE" }, _count: { _all: true } });
    return new Map(rows.map((row) => [row.classId, row._count._all]));
  }

  private toFacts(session: LoadedSession, candidates: Map<string, number>): SessionFacts {
    const date = isoDay(session.date);
    return {
      id: session.id, label: `${session.subject.name}${session.paperName ? ` (${session.paperName})` : ""}, ${date} ${session.startTime}`,
      date, startTime: session.startTime, endTime: session.endTime, classIds: session.classes.map((row) => row.classId),
      venueId: session.venueId, venueCapacity: session.venue?.capacity ?? null,
      candidates: session.classes.reduce((sum, row) => sum + (candidates.get(row.classId) ?? 0), 0),
      invigilators: session.invigilators.map((row) => ({ teacherId: row.teacherId, role: row.role })),
    };
  }

  private namesOf(sessions: LoadedSession[]): Names {
    const names: Names = { classes: new Map(), teachers: new Map(), venues: new Map() };
    for (const session of sessions) {
      for (const row of session.classes) names.classes.set(row.classId, row.class.name);
      for (const row of session.invigilators) names.teachers.set(row.teacherId, teacherName(row.teacher));
      if (session.venue) names.venues.set(session.venue.id, session.venue.name);
    }
    return names;
  }

  /** Every session of the school's active schedules on the given days, for school-wide clash checks. */
  private async sessionsOnDays(db: Db, schoolId: string, from: Date, to: Date) {
    return db.examSession.findMany({
      where: { schoolId, date: { gte: from, lte: to }, schedule: { status: { in: ["DRAFT", "PUBLISHED"] } } },
      include: sessionInclude,
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    });
  }

  /** Rejects a change that would double-book a class, venue or invigilator at the same time. */
  private assertNoClash(candidate: SessionFacts, others: LoadedSession[], termCandidates: Map<string, number>, names: Names) {
    const facts = [...others.filter((row) => row.id !== candidate.id).map((row) => this.toFacts(row, termCandidates)), candidate];
    const issues = findClashes(facts, names).filter((issue) => issue.sessionIds.includes(candidate.id));
    if (issues.length) throw new ConflictException(issues.map((issue) => issue.detail).join(" "));
  }

  // ---------------------------------------------------------------- lookups

  /** The lists the timetable builder needs, and nothing else: five small selects, no joins. */
  async options(schoolId: string) {
    const [classes, subjects, classrooms, teachers, classSubjects] = await Promise.all([
      this.prisma.client.class.findMany({ where: { schoolId, deletedAt: null, isActive: true }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
      this.prisma.client.subject.findMany({ where: { schoolId, deletedAt: null, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      this.prisma.client.classroom.findMany({ where: { schoolId }, select: { id: true, name: true, capacity: true }, orderBy: { name: "asc" } }),
      this.prisma.client.teacher.findMany({
        where: { schoolId, deletedAt: null, isActive: true },
        select: { id: true, firstName: true, lastName: true, profile: { select: { firstName: true, lastName: true } } },
      }),
      this.prisma.client.classSubject.findMany({
        where: { class: { schoolId, deletedAt: null, isActive: true }, subject: { deletedAt: null, isActive: true } },
        select: { classId: true, subjectId: true },
      }),
    ]);
    return {
      classes, subjects, classrooms, classSubjects,
      teachers: teachers
        .map((row) => ({ id: row.id, name: row.profile ? formatPersonName(row.profile) : `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim() }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  // ---------------------------------------------------------------- schedules

  listSchedules(schoolId: string, query: { status?: "DRAFT" | "PUBLISHED" | "ARCHIVED" }) {
    return this.prisma.client.examSchedule.findMany({
      where: { schoolId, ...(query.status ? { status: query.status } : {}) },
      include: { term: { select: { name: true } }, academicYear: { select: { name: true } }, _count: { select: { sessions: true } } },
      orderBy: [{ startDate: "desc" }, { name: "asc" }],
      take: 100,
    });
  }

  private async load(db: Db, schoolId: string, id: string) {
    const schedule = await db.examSchedule.findFirst({ where: { id, schoolId } });
    if (!schedule) throw new NotFoundException("Exam schedule not found.");
    return schedule;
  }

  async getSchedule(schoolId: string, id: string) {
    const schedule = await this.load(this.prisma.client, schoolId, id);
    const { sessions, issues } = await this.evaluate(this.prisma.client, schoolId, schedule);
    return {
      ...schedule,
      issues,
      canPublish: schedule.status === "DRAFT" && sessions.length > 0 && !issues.some((issue) => issue.severity === "BLOCKING"),
      sessions: sessions.map(({ loaded, facts }) => ({
        id: loaded.id, date: facts.date, startTime: loaded.startTime, endTime: loaded.endTime, subjectId: loaded.subjectId, subjectName: loaded.subject.name,
        paperName: loaded.paperName, instructions: loaded.instructions, venueId: loaded.venueId, venueName: loaded.venue?.name ?? null, venueCapacity: loaded.venue?.capacity ?? null,
        classes: loaded.classes.map((row) => ({ id: row.classId, name: row.class.name })), candidates: facts.candidates,
        requiredInvigilators: requiredInvigilators(facts.candidates, schedule.candidatesPerInvigilator),
        invigilators: loaded.invigilators.map((row) => ({ teacherId: row.teacherId, name: teacherName(row.teacher), role: row.role })),
      })),
    };
  }

  private async evaluate(db: Db, schoolId: string, schedule: { id: string; termId: string; startDate: Date; endDate: Date; candidatesPerInvigilator: number }) {
    const [all, candidates] = await Promise.all([this.sessionsOnDays(db, schoolId, schedule.startDate, schedule.endDate), this.candidatesByClass(db, schedule.termId)]);
    const names = this.namesOf(all);
    const mine = all.filter((row) => row.scheduleId === schedule.id);
    const mineIds = new Set(mine.map((row) => row.id));
    const facts = mine.map((row) => ({ loaded: row, facts: this.toFacts(row, candidates) }));
    // Clashes may involve another schedule's paper; everything else concerns only this schedule.
    const clashes = findClashes(all.map((row) => this.toFacts(row, candidates)), names).filter((issue) => issue.sessionIds.some((id) => mineIds.has(id)));
    const rest = findIssues(facts.map((row) => row.facts), schedule.candidatesPerInvigilator, names).filter((issue) => !CLASH_KINDS.has(issue.kind));
    const issues: ExamIssue[] = [...clashes, ...rest].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "BLOCKING" ? -1 : 1));
    return { sessions: facts, issues };
  }

  async validate(schoolId: string, id: string) {
    const schedule = await this.load(this.prisma.client, schoolId, id);
    const { sessions, issues } = await this.evaluate(this.prisma.client, schoolId, schedule);
    return { issues, canPublish: schedule.status === "DRAFT" && sessions.length > 0 && !issues.some((issue) => issue.severity === "BLOCKING") };
  }

  async createSchedule(schoolId: string, actor: ExamActor, input: ExamScheduleInput) {
    const year = await this.prisma.client.academicYear.findFirst({ where: { id: input.academicYearId, schoolId }, select: { startDate: true, endDate: true } });
    if (!year) throw new NotFoundException("Academic year not found.");
    const term = await this.prisma.client.term.findFirst({ where: { id: input.termId, academicYearId: input.academicYearId }, select: { id: true } });
    if (!term) throw new BadRequestException("That term does not belong to the chosen academic year.");
    if (asDay(input.startDate) < year.startDate || asDay(input.endDate) > year.endDate) throw new BadRequestException("The exam dates must fall within the academic year.");
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const created = await tx.examSchedule.create({
          data: { schoolId, academicYearId: input.academicYearId, termId: input.termId, name: input.name, kind: input.kind, startDate: asDay(input.startDate), endDate: asDay(input.endDate), candidatesPerInvigilator: input.candidatesPerInvigilator, createdById: actor.id },
        });
        await this.audit(tx, schoolId, actor.id, created.id, "SCHEDULE_CREATED", { name: created.name });
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("A schedule with that name already exists for this term.");
      throw error;
    }
  }

  async updateSchedule(schoolId: string, actor: ExamActor, id: string, input: UpdateExamScheduleInput) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const current = await this.load(tx, schoolId, id);
      if (current.status !== "DRAFT") throw new ConflictException("Only a draft schedule can be edited. Unpublish it first.");
      const start = input.startDate ? asDay(input.startDate) : current.startDate;
      const end = input.endDate ? asDay(input.endDate) : current.endDate;
      if (end < start) throw new BadRequestException("The end date cannot be before the start date.");
      const outside = await tx.examSession.count({ where: { scheduleId: id, OR: [{ date: { lt: start } }, { date: { gt: end } }] } });
      if (outside) throw new ConflictException(`${outside} paper(s) fall outside those dates. Move them first.`);
      try {
        const updated = await tx.examSchedule.update({
          where: { id },
          data: { ...(input.name ? { name: input.name } : {}), ...(input.kind ? { kind: input.kind } : {}), startDate: start, endDate: end, ...(input.candidatesPerInvigilator ? { candidatesPerInvigilator: input.candidatesPerInvigilator } : {}) },
        });
        await this.audit(tx, schoolId, actor.id, id, "SCHEDULE_UPDATED");
        return updated;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("A schedule with that name already exists for this term.");
        throw error;
      }
    });
  }

  async deleteSchedule(schoolId: string, actor: ExamActor, id: string) {
    return this.prisma.client.$transaction(async (tx) => {
      const current = await this.load(tx, schoolId, id);
      if (current.status !== "DRAFT") throw new ConflictException("Only a draft schedule can be deleted.");
      await tx.examSchedule.delete({ where: { id } });
      await this.audit(tx, schoolId, actor.id, id, "SCHEDULE_DELETED", { name: current.name });
      return { deleted: true };
    });
  }

  async publish(schoolId: string, actor: ExamActor, id: string) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const schedule = await this.load(tx, schoolId, id);
      if (schedule.status !== "DRAFT") throw new ConflictException("Only a draft schedule can be published.");
      const { sessions, issues } = await this.evaluate(tx, schoolId, schedule);
      if (!sessions.length) throw new ConflictException("Add at least one paper before publishing.");
      const blocking = issues.filter((issue) => issue.severity === "BLOCKING");
      if (blocking.length) {
        throw new ConflictException(`Resolve ${blocking.length} blocking issue(s) first: ${blocking.slice(0, 3).map((issue) => issue.detail).join(" ")}${blocking.length > 3 ? " …" : ""}`);
      }
      const published = await tx.examSchedule.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: new Date(), publishedById: actor.id } });
      await this.audit(tx, schoolId, actor.id, id, "SCHEDULE_PUBLISHED", { papers: sessions.length, warnings: issues.length });
      return { schedule: published, warnings: issues };
    });
  }

  async unpublish(schoolId: string, actor: ExamActor, id: string) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const schedule = await this.load(tx, schoolId, id);
      if (schedule.status !== "PUBLISHED") throw new ConflictException("Only a published schedule can be unpublished.");
      if (isoDay(schedule.startDate) <= todayIso()) throw new ConflictException("The exams have started, so the timetable can no longer be unpublished.");
      const updated = await tx.examSchedule.update({ where: { id }, data: { status: "DRAFT", publishedAt: null, publishedById: null } });
      await this.audit(tx, schoolId, actor.id, id, "SCHEDULE_UNPUBLISHED");
      return updated;
    });
  }

  async archive(schoolId: string, actor: ExamActor, id: string) {
    return this.prisma.client.$transaction(async (tx) => {
      const schedule = await this.load(tx, schoolId, id);
      if (schedule.status === "ARCHIVED") throw new ConflictException("This schedule is already archived.");
      if (schedule.status === "PUBLISHED" && isoDay(schedule.endDate) >= todayIso()) throw new ConflictException("A published schedule can be archived once its exams have finished.");
      const updated = await tx.examSchedule.update({ where: { id }, data: { status: "ARCHIVED" } });
      await this.audit(tx, schoolId, actor.id, id, "SCHEDULE_ARCHIVED");
      return updated;
    });
  }

  // ---------------------------------------------------------------- papers

  private async validatePaper(tx: Prisma.TransactionClient, schoolId: string, subjectId: string, classIds: string[], venueId: string | null | undefined) {
    const subject = await tx.subject.findFirst({ where: { id: subjectId, schoolId, deletedAt: null, isActive: true }, select: { name: true } });
    if (!subject) throw new NotFoundException("Subject not found.");
    const classes = await tx.class.findMany({ where: { id: { in: classIds }, schoolId, deletedAt: null }, select: { id: true, name: true } });
    if (classes.length !== classIds.length) throw new NotFoundException("One or more classes were not found.");
    const taught = await tx.classSubject.findMany({ where: { subjectId, classId: { in: classIds } }, select: { classId: true } });
    const missing = classes.filter((row) => !taught.some((item) => item.classId === row.id));
    if (missing.length) throw new ConflictException(`${subject.name} is not taught in ${missing.map((row) => row.name).join(", ")}.`);
    if (venueId && !(await tx.classroom.count({ where: { id: venueId, schoolId } }))) throw new NotFoundException("Venue not found.");
  }

  private async draftSchedule(tx: Prisma.TransactionClient, schoolId: string, scheduleId: string) {
    const schedule = await this.load(tx, schoolId, scheduleId);
    if (schedule.status !== "DRAFT") throw new ConflictException("Papers can only be changed while the schedule is a draft. Unpublish it first.");
    return schedule;
  }

  private assertWithin(schedule: { startDate: Date; endDate: Date }, date: string) {
    if (asDay(date) < schedule.startDate || asDay(date) > schedule.endDate) throw new BadRequestException("The paper's date is outside the schedule's dates.");
  }

  async createSession(schoolId: string, actor: ExamActor, scheduleId: string, input: ExamSessionInput) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const schedule = await this.draftSchedule(tx, schoolId, scheduleId);
      this.assertWithin(schedule, input.date);
      await this.validatePaper(tx, schoolId, input.subjectId, input.classIds, input.venueId);
      const [others, candidates] = await Promise.all([this.sessionsOnDays(tx, schoolId, asDay(input.date), asDay(input.date)), this.candidatesByClass(tx, schedule.termId)]);
      const venue = input.venueId ? await tx.classroom.findUniqueOrThrow({ where: { id: input.venueId }, select: { id: true, name: true, capacity: true } }) : null;
      const names = this.namesOf(others);
      for (const classRow of await tx.class.findMany({ where: { id: { in: input.classIds } }, select: { id: true, name: true } })) names.classes.set(classRow.id, classRow.name);
      if (venue) names.venues.set(venue.id, venue.name);
      this.assertNoClash(
        { id: "pending", label: "this paper", date: input.date, startTime: input.startTime, endTime: input.endTime, classIds: input.classIds, venueId: input.venueId ?? null, venueCapacity: venue?.capacity ?? null, candidates: 0, invigilators: [] },
        others, candidates, names,
      );
      const created = await tx.examSession.create({
        data: {
          scheduleId, schoolId, date: asDay(input.date), startTime: input.startTime, endTime: input.endTime, subjectId: input.subjectId, venueId: input.venueId ?? null,
          paperName: input.paperName || null, instructions: input.instructions || null, classes: { create: input.classIds.map((classId) => ({ classId })) },
        },
      });
      await this.audit(tx, schoolId, actor.id, created.id, "PAPER_ADDED", { scheduleId, date: input.date });
      return created;
    });
  }

  async updateSession(schoolId: string, actor: ExamActor, sessionId: string, input: UpdateExamSessionInput) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const current = await tx.examSession.findFirst({ where: { id: sessionId, schoolId }, include: sessionInclude });
      if (!current) throw new NotFoundException("Paper not found.");
      const schedule = await this.draftSchedule(tx, schoolId, current.scheduleId);
      const date = input.date ?? isoDay(current.date);
      const startTime = input.startTime ?? current.startTime;
      const endTime = input.endTime ?? current.endTime;
      if (endTime <= startTime) throw new BadRequestException("The paper must end after it starts.");
      const classIds = input.classIds ?? current.classes.map((row) => row.classId);
      const subjectId = input.subjectId ?? current.subjectId;
      const venueId = input.venueId === undefined ? current.venueId : input.venueId;
      this.assertWithin(schedule, date);
      await this.validatePaper(tx, schoolId, subjectId, classIds, venueId);
      const [others, candidates] = await Promise.all([this.sessionsOnDays(tx, schoolId, asDay(date), asDay(date)), this.candidatesByClass(tx, schedule.termId)]);
      const venue = venueId ? await tx.classroom.findUniqueOrThrow({ where: { id: venueId }, select: { id: true, name: true, capacity: true } }) : null;
      const names = this.namesOf([...others, current]);
      for (const classRow of await tx.class.findMany({ where: { id: { in: classIds } }, select: { id: true, name: true } })) names.classes.set(classRow.id, classRow.name);
      if (venue) names.venues.set(venue.id, venue.name);
      this.assertNoClash(
        { id: sessionId, label: "this paper", date, startTime, endTime, classIds, venueId: venueId ?? null, venueCapacity: venue?.capacity ?? null, candidates: 0, invigilators: current.invigilators.map((row) => ({ teacherId: row.teacherId, role: row.role })) },
        others, candidates, names,
      );
      if (input.classIds) await tx.examSessionClass.deleteMany({ where: { sessionId } });
      const updated = await tx.examSession.update({
        where: { id: sessionId },
        data: {
          date: asDay(date), startTime, endTime, subjectId, venueId: venueId ?? null,
          ...(input.paperName !== undefined ? { paperName: input.paperName || null } : {}), ...(input.instructions !== undefined ? { instructions: input.instructions || null } : {}),
          ...(input.classIds ? { classes: { create: classIds.map((classId) => ({ classId })) } } : {}),
        },
      });
      await this.audit(tx, schoolId, actor.id, sessionId, "PAPER_UPDATED");
      return updated;
    });
  }

  async deleteSession(schoolId: string, actor: ExamActor, sessionId: string) {
    return this.prisma.client.$transaction(async (tx) => {
      const current = await tx.examSession.findFirst({ where: { id: sessionId, schoolId }, select: { scheduleId: true } });
      if (!current) throw new NotFoundException("Paper not found.");
      await this.draftSchedule(tx, schoolId, current.scheduleId);
      await tx.examSession.delete({ where: { id: sessionId } });
      await this.audit(tx, schoolId, actor.id, sessionId, "PAPER_REMOVED");
      return { deleted: true };
    });
  }

  // ---------------------------------------------------------------- invigilation

  /** Replaces a paper's roster. Allowed on a published timetable, since cover changes late. */
  async setInvigilators(schoolId: string, actor: ExamActor, sessionId: string, input: InvigilatorRosterInput) {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lock(tx, schoolId);
      const current = await tx.examSession.findFirst({ where: { id: sessionId, schoolId }, include: sessionInclude });
      if (!current) throw new NotFoundException("Paper not found.");
      const schedule = await this.load(tx, schoolId, current.scheduleId);
      if (schedule.status === "ARCHIVED") throw new ConflictException("An archived schedule cannot be changed.");
      const teacherIds = input.invigilators.map((row) => row.teacherId);
      const teachers = await tx.teacher.findMany({
        where: { id: { in: teacherIds }, schoolId, deletedAt: null, isActive: true },
        select: { id: true, firstName: true, lastName: true, profile: { select: { firstName: true, lastName: true } } },
      });
      if (teachers.length !== teacherIds.length) throw new NotFoundException("One or more teachers were not found or are inactive.");
      const date = isoDay(current.date);
      const [others, candidates] = await Promise.all([this.sessionsOnDays(tx, schoolId, current.date, current.date), this.candidatesByClass(tx, schedule.termId)]);
      const names = this.namesOf([...others, current]);
      for (const teacher of teachers) names.teachers.set(teacher.id, teacher.profile ? formatPersonName(teacher.profile) : `${teacher.firstName ?? ""} ${teacher.lastName ?? ""}`.trim());
      const facts = this.toFacts(current, candidates);
      this.assertNoClash({ ...facts, id: sessionId, date, invigilators: input.invigilators }, others, candidates, names);
      await tx.examInvigilator.deleteMany({ where: { sessionId } });
      if (input.invigilators.length) await tx.examInvigilator.createMany({ data: input.invigilators.map((row) => ({ sessionId, teacherId: row.teacherId, role: row.role })) });
      await this.audit(tx, schoolId, actor.id, sessionId, "ROSTER_SET", { invigilators: input.invigilators.length });
      return { sessionId, invigilators: input.invigilators };
    });
  }

  /** A teacher's upcoming invigilation duties on published timetables. */
  async myDuties(schoolId: string, actor: ExamActor) {
    const { teacherId } = await this.teacherScope.getAssignments(schoolId, actor.id);
    if (!teacherId) return [];
    const rows = await this.prisma.client.examInvigilator.findMany({
      where: { teacherId, session: { schoolId, date: { gte: asDay(todayIso()) }, schedule: { status: "PUBLISHED" } } },
      include: { session: { include: { subject: { select: { name: true } }, venue: { select: { name: true } }, classes: { select: { class: { select: { name: true } } } }, schedule: { select: { name: true } } } } },
      orderBy: [{ session: { date: "asc" } }, { session: { startTime: "asc" } }],
      take: 200,
    });
    return rows.map((row) => ({
      sessionId: row.sessionId, role: row.role, schedule: row.session.schedule.name, date: isoDay(row.session.date), startTime: row.session.startTime, endTime: row.session.endTime,
      subject: row.session.subject.name, paperName: row.session.paperName, venue: row.session.venue?.name ?? null, classes: row.session.classes.map((item) => item.class.name),
    }));
  }

  /**
   * The published timetable. A pupil sees only their own class's papers; staff may filter by class.
   * Invigilator names are never included.
   */
  async publishedTimetable(schoolId: string, actor: ExamActor, classId?: string) {
    let scopeClass = classId;
    if (actor.role === "student") {
      const student = await this.prisma.client.student.findFirst({ where: { schoolId, deletedAt: null, profile: { userId: actor.id } }, select: { classId: true } });
      if (!student?.classId) return [];
      scopeClass = student.classId;
    }
    const rows = await this.prisma.client.examSession.findMany({
      where: { schoolId, schedule: { status: "PUBLISHED" }, ...(scopeClass ? { classes: { some: { classId: scopeClass } } } : {}) },
      include: { subject: { select: { name: true } }, venue: { select: { name: true } }, classes: { select: { class: { select: { name: true } } } }, schedule: { select: { name: true } } },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
      take: 500,
    });
    return rows.map((row) => ({
      id: row.id, schedule: row.schedule.name, date: isoDay(row.date), startTime: row.startTime, endTime: row.endTime, subject: row.subject.name, paperName: row.paperName,
      venue: row.venue?.name ?? null, instructions: row.instructions, classes: row.classes.map((item) => item.class.name),
    }));
  }
}
