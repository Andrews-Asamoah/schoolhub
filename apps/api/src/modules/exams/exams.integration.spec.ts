import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { ExamActor, ExamTimetableService } from "./exams.service.js";

vi.mock("../../env.js", () => ({ env: {} }));
const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => {
  try {
    return /test/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
})();

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!enabled)("exam timetable (PostgreSQL)", { timeout: 90000 }, () => {
  let db: PrismaClient;
  let service: ExamTimetableService;
  const key = "exam-" + Date.now().toString(36);
  let schoolId = "";
  const ids = { year: "", term: "", jhs1: "", jhs2: "", maths: "", english: "", art: "", hall: "", lab: "", mystery: "", t1: "", t2: "", t3: "", tOff: "" };
  const admin: ExamActor = { id: key + "-admin", role: "admin" };
  const teacherUser1 = key + "-t1";
  const studentUser = key + "-s1";
  const teacherIds = new Map<string, string>();
  let scheduleId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = (await import("../../prisma/prisma.client.js")).prisma;
    const { ExamTimetableService: Service } = await import("./exams.service.js");
    service = new Service({ client: db } as never, { getAssignments: async (_school: string, user: string) => ({ teacherId: teacherIds.get(user) ?? null }) } as never);

    await db.organization.create({ data: { id: key, slug: key, name: key } });
    schoolId = (await db.school.create({ data: { organizationId: key, name: key, code: key.toUpperCase(), subdomain: key } })).id;
    ids.year = (await db.academicYear.create({ data: { schoolId, name: "Year", startDate: new Date(day(-100)), endDate: new Date(day(200)), isCurrent: true } })).id;
    ids.term = (await db.term.create({ data: { academicYearId: ids.year, name: "Term 1", termNumber: 1, startDate: new Date(day(-30)), endDate: new Date(day(60)), isCurrent: true } })).id;
    ids.jhs1 = (await db.class.create({ data: { schoolId, name: "JHS 1", level: "JHS1", order: 7 } })).id;
    ids.jhs2 = (await db.class.create({ data: { schoolId, name: "JHS 2", level: "JHS2", order: 8 } })).id;
    for (const [field, name] of [["maths", "Mathematics"], ["english", "English"], ["art", "Art"]] as const) {
      ids[field] = (await db.subject.create({ data: { schoolId, name, code: `${key}-${name.slice(0, 3)}` } })).id;
    }
    for (const classId of [ids.jhs1, ids.jhs2]) await db.classSubject.createMany({ data: [{ classId, subjectId: ids.maths }, { classId, subjectId: ids.english }] });
    ids.hall = (await db.classroom.create({ data: { schoolId, name: "Hall", capacity: 40 } })).id;
    ids.lab = (await db.classroom.create({ data: { schoolId, name: "Lab", capacity: 10 } })).id;
    ids.mystery = (await db.classroom.create({ data: { schoolId, name: "Mystery room" } })).id;

    // 12 pupils in JHS 1 and 5 in JHS 2, each enrolled for the term.
    const roster = [...Array.from({ length: 12 }, (_, i) => ({ n: `a${i}`, classId: ids.jhs1 })), ...Array.from({ length: 5 }, (_, i) => ({ n: `b${i}`, classId: ids.jhs2 }))];
    const users = [...roster.map((row) => `${key}-${row.n}`), teacherUser1, key + "-t2", key + "-t3", key + "-toff", admin.id];
    await db.user.createMany({ data: users.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })) });
    const profiles = await db.userProfile.createManyAndReturn({ data: roster.map((row) => ({ userId: `${key}-${row.n}`, firstName: row.n, lastName: "Pupil" })) });
    const students = await db.student.createManyAndReturn({
      data: roster.map((row, i) => ({ schoolId, profileId: profiles[i]!.id, studentId: `${key}-${row.n}`, classId: row.classId, outstandingBalance: new Prisma.Decimal("0") })),
    });
    await db.enrollment.createMany({ data: students.map((student, i) => ({ studentId: student.id, classId: roster[i]!.classId, academicYearId: ids.year, termId: ids.term })) });
    // Let the first JHS 1 pupil act as a student user.
    await db.userProfile.update({ where: { id: profiles[0]!.id }, data: { userId: studentUser } }).catch(async () => {
      await db.user.create({ data: { id: studentUser, name: studentUser, email: `${studentUser}@example.test`, emailVerified: true } });
      await db.userProfile.update({ where: { id: profiles[0]!.id }, data: { userId: studentUser } });
    });

    const department = await db.department.create({ data: { schoolId, code: "ACA", name: "Academics" } });
    for (const [field, user, active] of [["t1", teacherUser1, true], ["t2", key + "-t2", true], ["t3", key + "-t3", true], ["tOff", key + "-toff", false]] as const) {
      const profile = await db.userProfile.create({ data: { userId: user, firstName: "Teacher", lastName: field.toUpperCase() } });
      ids[field] = (await db.teacher.create({ data: { schoolId, departmentId: department.id, teacherId: field, profileId: profile.id, isActive: active } })).id;
      teacherIds.set(user, ids[field]);
    }
  });

  afterAll(async () => {
    if (!db || !schoolId) return;
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = 'replica'");
      await tx.examInvigilator.deleteMany({ where: { session: { schoolId } } });
      await tx.examSessionClass.deleteMany({ where: { session: { schoolId } } });
      await tx.examSession.deleteMany({ where: { schoolId } });
      await tx.examSchedule.deleteMany({ where: { schoolId } });
      await tx.auditLog.deleteMany({ where: { schoolId } });
      await tx.enrollment.deleteMany({ where: { academicYearId: ids.year } });
      await tx.student.deleteMany({ where: { schoolId } });
      await tx.teacher.deleteMany({ where: { schoolId } });
      await tx.department.deleteMany({ where: { schoolId } });
      await tx.classSubject.deleteMany({ where: { class: { schoolId } } });
      await tx.classroom.deleteMany({ where: { schoolId } });
      await tx.subject.deleteMany({ where: { schoolId } });
      await tx.class.deleteMany({ where: { schoolId } });
      await tx.term.deleteMany({ where: { academicYearId: ids.year } });
      await tx.academicYear.deleteMany({ where: { schoolId } });
      await tx.userProfile.deleteMany({ where: { OR: [{ userId: { startsWith: key } }] } });
      await tx.school.deleteMany({ where: { id: schoolId } });
      await tx.organization.deleteMany({ where: { id: key } });
      await tx.user.deleteMany({ where: { id: { startsWith: key } } });
    });
    await db.$disconnect();
  });

  const paper = (patch: Record<string, unknown> = {}) => ({ date: day(12), startTime: "09:00", endTime: "11:00", subjectId: ids.maths, classIds: [ids.jhs1], venueId: ids.hall, ...patch }) as never;

  describe("lookups", () => {
    it("lists only what the builder needs, with active teachers and the subjects each class takes", async () => {
      const options = await service.options(schoolId);
      expect(options.classes.map((row) => row.name).sort()).toEqual(["JHS 1", "JHS 2"]);
      expect(options.subjects.map((row) => row.name).sort()).toEqual(["Art", "English", "Mathematics"]);
      expect(options.classrooms.find((row) => row.name === "Mystery room")).toMatchObject({ capacity: null });
      expect(options.classrooms.find((row) => row.name === "Hall")).toMatchObject({ capacity: 40 });
      // The inactive teacher is not offered; names come from the profile.
      expect(options.teachers.map((row) => row.name)).toEqual(["Teacher T1", "Teacher T2", "Teacher T3"]);
      // Art is taught in neither class, Mathematics and English in both.
      expect(options.classSubjects).toHaveLength(4);
      expect(options.classSubjects.some((row) => row.subjectId === ids.art)).toBe(false);
    });
  });

  describe("schedules", () => {
    it("creates a schedule inside the academic year and term, and refuses duplicates", async () => {
      const base = { academicYearId: ids.year, termId: ids.term, name: "End of Term 1", kind: "END_OF_TERM" as const, startDate: day(10), endDate: day(20), candidatesPerInvigilator: 10 };
      scheduleId = (await service.createSchedule(schoolId, admin, base)).id;
      await expect(service.createSchedule(schoolId, admin, base)).rejects.toThrow(/already exists/);
      await expect(service.createSchedule(schoolId, admin, { ...base, name: "Too late", endDate: day(300) })).rejects.toThrow(/within the academic year/);
      const otherYear = await db.academicYear.create({ data: { schoolId, name: "Other", startDate: new Date(day(300)), endDate: new Date(day(500)) } });
      const otherTerm = await db.term.create({ data: { academicYearId: otherYear.id, name: "T", termNumber: 1, startDate: new Date(day(300)), endDate: new Date(day(400)) } });
      await expect(service.createSchedule(schoolId, admin, { ...base, name: "Wrong term", termId: otherTerm.id })).rejects.toThrow(/does not belong/);
      await db.term.delete({ where: { id: otherTerm.id } });
      await db.academicYear.delete({ where: { id: otherYear.id } });
    });
  });

  describe("papers", () => {
    it("checks dates, subjects and teaching before saving a paper", async () => {
      await expect(service.createSession(schoolId, admin, scheduleId, paper({ date: day(30) }))).rejects.toThrow(/outside the schedule/);
      await expect(service.createSession(schoolId, admin, scheduleId, paper({ subjectId: ids.art }))).rejects.toThrow(/Art is not taught in JHS 1/);
      await expect(service.createSession(schoolId, admin, scheduleId, paper({ venueId: "nope" }))).rejects.toThrow(/Venue not found/);
    });

    it("rejects a class or venue double-booking at save time but allows back-to-back papers", async () => {
      const first = await service.createSession(schoolId, admin, scheduleId, paper());
      await expect(service.createSession(schoolId, admin, scheduleId, paper({ subjectId: ids.english, startTime: "10:00", endTime: "12:00", venueId: ids.lab }))).rejects.toThrow(/JHS 1 would sit/);
      await expect(service.createSession(schoolId, admin, scheduleId, paper({ subjectId: ids.english, classIds: [ids.jhs2], startTime: "10:00", endTime: "12:00" }))).rejects.toThrow(/Hall is used for/);
      await expect(service.createSession(schoolId, admin, scheduleId, paper({ subjectId: ids.english, startTime: "11:00", endTime: "13:00", venueId: ids.lab }))).resolves.toBeTruthy();
      await service.deleteSession(schoolId, admin, (await db.examSession.findFirstOrThrow({ where: { scheduleId, startTime: "11:00" } })).id);
      expect(first.id).toBeTruthy();
    });
  });

  describe("invigilation", () => {
    it("assigns invigilators, replaces the roster, and refuses double-booked or inactive teachers", async () => {
      const mathsId = (await db.examSession.findFirstOrThrow({ where: { scheduleId, startTime: "09:00" } })).id;
      const second = await service.createSession(schoolId, admin, scheduleId, paper({ subjectId: ids.english, classIds: [ids.jhs2], startTime: "09:30", endTime: "10:30", venueId: ids.lab }));
      await service.setInvigilators(schoolId, admin, mathsId, { invigilators: [{ teacherId: ids.t1, role: "CHIEF" }, { teacherId: ids.t2, role: "INVIGILATOR" }] });
      await expect(service.setInvigilators(schoolId, admin, second.id, { invigilators: [{ teacherId: ids.t2, role: "CHIEF" }] })).rejects.toThrow(/cannot invigilate .* at the same time/);
      await expect(service.setInvigilators(schoolId, admin, second.id, { invigilators: [{ teacherId: ids.tOff, role: "CHIEF" }] })).rejects.toThrow(/inactive/);
      await service.setInvigilators(schoolId, admin, second.id, { invigilators: [{ teacherId: ids.t3, role: "CHIEF" }] });
      await service.setInvigilators(schoolId, admin, mathsId, { invigilators: [{ teacherId: ids.t1, role: "CHIEF" }] });
      expect(await db.examInvigilator.count({ where: { sessionId: mathsId } })).toBe(1);
    });
  });

  describe("validation and publication", () => {
    it("blocks publication while a venue is too small, then publishes once fixed", async () => {
      const mathsId = (await db.examSession.findFirstOrThrow({ where: { scheduleId, startTime: "09:00" } })).id;
      // Moving the 12-candidate paper into the Lab is refused: the 09:30 paper already uses it.
      await expect(service.updateSession(schoolId, admin, mathsId, { venueId: ids.lab })).rejects.toThrow(/Lab is used for/);
      expect((await service.getSchedule(schoolId, scheduleId)).sessions.find((row) => row.id === mathsId)?.candidates).toBe(12);

      const overCapacity = await service.createSession(schoolId, admin, scheduleId, paper({ date: day(14), subjectId: ids.english, venueId: ids.lab }));
      const validation = await service.validate(schoolId, scheduleId);
      expect(validation.canPublish).toBe(false);
      expect(validation.issues.find((issue) => issue.kind === "VENUE_OVER_CAPACITY")).toMatchObject({ severity: "BLOCKING", sessionIds: [overCapacity.id] });
      await expect(service.publish(schoolId, admin, scheduleId)).rejects.toThrow(/Resolve 1 blocking issue/);

      await service.updateSession(schoolId, admin, overCapacity.id, { venueId: ids.hall });
      const fixed = await service.validate(schoolId, scheduleId);
      expect(fixed.canPublish).toBe(true);
      expect(fixed.issues.every((issue) => issue.severity === "WARNING")).toBe(true);
      expect(fixed.issues.map((issue) => issue.kind)).toContain("UNDER_STAFFED");
    });

    it("refuses an empty schedule", async () => {
      const empty = await service.createSchedule(schoolId, admin, { academicYearId: ids.year, termId: ids.term, name: "Empty", kind: "MOCK", startDate: day(40), endDate: day(41), candidatesPerInvigilator: 30 });
      await expect(service.publish(schoolId, admin, empty.id)).rejects.toThrow(/at least one paper/);
    });

    it("publishes, then freezes papers but still lets the roster change", async () => {
      const result = await service.publish(schoolId, admin, scheduleId);
      expect(result.schedule.status).toBe("PUBLISHED");
      expect(result.warnings.some((issue) => issue.kind === "UNDER_STAFFED")).toBe(true);
      const paperId = (await db.examSession.findFirstOrThrow({ where: { scheduleId, startTime: "09:00", classes: { some: { classId: ids.jhs1 } } } })).id;
      await expect(service.updateSession(schoolId, admin, paperId, { startTime: "08:00", endTime: "09:00" })).rejects.toThrow(/while the schedule is a draft/);
      await expect(service.deleteSession(schoolId, admin, paperId)).rejects.toThrow(/while the schedule is a draft/);
      await expect(service.updateSchedule(schoolId, admin, scheduleId, { name: "Renamed" })).rejects.toThrow(/Only a draft/);
      await service.setInvigilators(schoolId, admin, paperId, { invigilators: [{ teacherId: ids.t1, role: "CHIEF" }, { teacherId: ids.t2, role: "RELIEF" }] });
      expect(await db.examInvigilator.count({ where: { sessionId: paperId } })).toBe(2);
    });

    it("catches clashes with another schedule's papers across the whole school", async () => {
      const mock = await service.createSchedule(schoolId, admin, { academicYearId: ids.year, termId: ids.term, name: "Mock", kind: "MOCK", startDate: day(10), endDate: day(20), candidatesPerInvigilator: 30 });
      await expect(service.createSession(schoolId, admin, mock.id, paper({ subjectId: ids.english, classIds: [ids.jhs2], venueId: ids.hall }))).rejects.toThrow(/Hall is used for/);
      await expect(service.createSession(schoolId, admin, mock.id, paper({ subjectId: ids.english, classIds: [ids.jhs1], venueId: ids.mystery }))).rejects.toThrow(/JHS 1 would sit/);
    });
  });

  describe("who sees what", () => {
    it("shows a teacher only their own duties and a pupil only their own class, without invigilator names", async () => {
      const duties = await service.myDuties(schoolId, { id: teacherUser1, role: "teacher" });
      expect(duties.length).toBeGreaterThan(0);
      expect(duties.every((row) => row.role === "CHIEF" && row.schedule === "End of Term 1")).toBe(true);
      expect(await service.myDuties(schoolId, { id: "someone-else", role: "teacher" })).toEqual([]);

      const mine = await service.publishedTimetable(schoolId, { id: studentUser, role: "student" });
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((row) => row.classes.includes("JHS 1"))).toBe(true);
      expect(JSON.stringify(mine)).not.toMatch(/invigilator|Teacher T1/i);
      expect(await service.publishedTimetable(schoolId, { id: "not-a-pupil", role: "student" })).toEqual([]);

      const staffView = await service.publishedTimetable(schoolId, admin, ids.jhs2);
      expect(staffView.every((row) => row.classes.includes("JHS 2"))).toBe(true);
    });

    it("does not show unpublished schedules to anyone", async () => {
      const draft = await service.createSchedule(schoolId, admin, { academicYearId: ids.year, termId: ids.term, name: "Hidden", kind: "OTHER", startDate: day(50), endDate: day(51), candidatesPerInvigilator: 30 });
      await service.createSession(schoolId, admin, draft.id, paper({ date: day(50), subjectId: ids.english, classIds: [ids.jhs1] }));
      expect((await service.publishedTimetable(schoolId, admin)).some((row) => row.schedule === "Hidden")).toBe(false);
    });
  });

  describe("lifecycle and guard rails", () => {
    it("unpublishes only before the exams start, and archives only after they finish", async () => {
      await expect(service.archive(schoolId, admin, scheduleId)).rejects.toThrow(/once its exams have finished/);
      const back = await service.unpublish(schoolId, admin, scheduleId);
      expect(back.status).toBe("DRAFT");
      await service.publish(schoolId, admin, scheduleId);
      await db.examSchedule.update({ where: { id: scheduleId }, data: { startDate: new Date(day(-1)) } });
      await expect(service.unpublish(schoolId, admin, scheduleId)).rejects.toThrow(/exams have started/);
      await db.examSchedule.update({ where: { id: scheduleId }, data: { endDate: new Date(day(-1)) } });
      expect((await service.archive(schoolId, admin, scheduleId)).status).toBe("ARCHIVED");
      await expect(service.setInvigilators(schoolId, admin, (await db.examSession.findFirstOrThrow({ where: { scheduleId } })).id, { invigilators: [] })).rejects.toThrow(/archived/);
    });

    it("rejects malformed times and backwards ranges at the database", async () => {
      const draft = (await db.examSchedule.findFirstOrThrow({ where: { schoolId, name: "Hidden" } })).id;
      const base = { scheduleId: draft, schoolId, date: new Date(day(50)), subjectId: ids.maths };
      await expect(db.examSession.create({ data: { ...base, startTime: "9:00", endTime: "11:00" } })).rejects.toThrow();
      await expect(db.examSession.create({ data: { ...base, startTime: "11:00", endTime: "09:00" } })).rejects.toThrow();
      await expect(db.examSchedule.create({ data: { schoolId, academicYearId: ids.year, termId: ids.term, name: "Bad", kind: "OTHER", startDate: new Date(day(5)), endDate: new Date(day(1)), createdById: admin.id } })).rejects.toThrow();
    });
  });
});
