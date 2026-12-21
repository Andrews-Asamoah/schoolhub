import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";
import { decideExeatSchema } from "@schoolhub/shared";
import type { BoardingActor, BoardingService } from "./boarding.service.js";

vi.mock("../../env.js", () => ({ env: {} }));
const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => {
  try {
    return /test/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
})();

const isoDay = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const hours = (offset: number) => new Date(Date.now() + offset * 3_600_000).toISOString();

describe.skipIf(!enabled)("boarding (PostgreSQL)", { timeout: 60000 }, () => {
  let db: PrismaClient;
  let service: BoardingService;
  const key = "board-" + Date.now().toString(36);
  let schoolId = "";
  const ids = { boysDorm: "", girlsDorm: "", wardenA: "", wardenB: "", teacherUserA: key + "-ta", teacherUserB: key + "-tb", plainTeacher: key + "-tp" };
  const pupil: Record<"kofi" | "yaw" | "kwesi" | "ama" | "nogender", string> = { kofi: "", yaw: "", kwesi: "", ama: "", nogender: "" };
  const head: BoardingActor = { id: key + "-head", role: "headteacher" };
  const admin: BoardingActor = { id: key + "-admin", role: "admin" };
  const wardenA: BoardingActor = { id: ids.teacherUserA, role: "teacher" };
  const wardenB: BoardingActor = { id: ids.teacherUserB, role: "teacher" };
  const otherTeacher: BoardingActor = { id: ids.plainTeacher, role: "teacher" };
  const teacherIds = new Map<string, string>();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = (await import("../../prisma/prisma.client.js")).prisma;
    const { BoardingService: Service } = await import("./boarding.service.js");
    service = new Service({ client: db } as never, { getAssignments: async (_school: string, user: string) => ({ teacherId: teacherIds.get(user) ?? null }) } as never);

    const users = [head.id, admin.id, ids.teacherUserA, ids.teacherUserB, ids.plainTeacher, ...["kofi", "yaw", "kwesi", "ama", "nogender"].map((n) => `${key}-${n}`)];
    await db.user.createMany({ data: users.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })) });
    await db.organization.create({ data: { id: key, slug: key, name: key } });
    schoolId = (await db.school.create({ data: { organizationId: key, name: key, code: key.toUpperCase(), subdomain: key } })).id;
    const department = await db.department.create({ data: { schoolId, code: "ACA", name: "Academics" } });
    for (const [user, label] of [[ids.teacherUserA, "A"], [ids.teacherUserB, "B"], [ids.plainTeacher, "P"]] as const) {
      const profile = await db.userProfile.create({ data: { userId: user, firstName: "Warden", lastName: label } });
      const teacher = await db.teacher.create({ data: { schoolId, departmentId: department.id, teacherId: label, profileId: profile.id } });
      teacherIds.set(user, teacher.id);
    }
    ids.wardenA = teacherIds.get(ids.teacherUserA)!;
    ids.wardenB = teacherIds.get(ids.teacherUserB)!;
    for (const [name, gender, last] of [["kofi", "MALE", "Mensah"], ["yaw", "MALE", "Boateng"], ["kwesi", "MALE", "Appiah"], ["ama", "FEMALE", "Owusu"], ["nogender", null, "Unknown"]] as const) {
      const profile = await db.userProfile.create({ data: { userId: `${key}-${name}`, firstName: name, lastName: last, gender } });
      pupil[name] = (await db.student.create({ data: { schoolId, profileId: profile.id, studentId: `${key}-${name}`, outstandingBalance: new Prisma.Decimal("0") } })).id;
    }
  });

  afterAll(async () => {
    if (!db || !schoolId) return;
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = 'replica'");
      await tx.boardingRollCallEntry.deleteMany({ where: { rollCall: { schoolId } } });
      await tx.boardingRollCall.deleteMany({ where: { schoolId } });
      await tx.boardingExeat.deleteMany({ where: { schoolId } });
      await tx.residencyPlacement.deleteMany({ where: { schoolId } });
      await tx.dormitory.deleteMany({ where: { schoolId } });
      await tx.auditLog.deleteMany({ where: { schoolId } });
      await tx.student.deleteMany({ where: { schoolId } });
      await tx.teacher.deleteMany({ where: { schoolId } });
      await tx.department.deleteMany({ where: { schoolId } });
      await tx.userProfile.deleteMany({ where: { userId: { startsWith: key } } });
      await tx.school.deleteMany({ where: { id: schoolId } });
      await tx.organization.deleteMany({ where: { id: key } });
      await tx.user.deleteMany({ where: { id: { startsWith: key } } });
    });
    await db.$disconnect();
  });

  describe("dormitories and placement", () => {
    it("creates dormitories, refuses duplicates and non-managers", async () => {
      ids.boysDorm = (await service.createDormitory(schoolId, admin, { name: "Nkrumah House", gender: "BOYS", capacity: 2, wardenTeacherId: ids.wardenA })).id;
      ids.girlsDorm = (await service.createDormitory(schoolId, admin, { name: "Aggrey House", gender: "GIRLS", capacity: 5, wardenTeacherId: ids.wardenB })).id;
      await expect(service.createDormitory(schoolId, wardenA, { name: "Other", gender: "MIXED", capacity: 3 })).rejects.toThrow(/school manager/);
      await expect(service.createDormitory(schoolId, admin, { name: "Nkrumah House", gender: "BOYS", capacity: 3 })).rejects.toThrow(/already exists/);
    });

    it("enforces gender, capacity and bed labels", async () => {
      const today = isoDay();
      await expect(service.place(schoolId, admin, { studentId: pupil.ama, type: "BOARDER", dormitoryId: ids.boysDorm, effectiveFrom: today })).rejects.toThrow(/boys/);
      await expect(service.place(schoolId, admin, { studentId: pupil.nogender, type: "BOARDER", dormitoryId: ids.boysDorm, effectiveFrom: today })).rejects.toThrow(/Record the pupil's gender/);
      await service.place(schoolId, admin, { studentId: pupil.kofi, type: "BOARDER", dormitoryId: ids.boysDorm, bedLabel: "A1", effectiveFrom: today });
      await expect(service.place(schoolId, admin, { studentId: pupil.yaw, type: "BOARDER", dormitoryId: ids.boysDorm, bedLabel: "A1", effectiveFrom: today })).rejects.toThrow(/already taken/);
      await service.place(schoolId, admin, { studentId: pupil.yaw, type: "BOARDER", dormitoryId: ids.boysDorm, bedLabel: "A2", effectiveFrom: today });
      await expect(service.place(schoolId, admin, { studentId: pupil.kwesi, type: "BOARDER", dormitoryId: ids.boysDorm, bedLabel: "A3", effectiveFrom: today })).rejects.toThrow(/Nkrumah House is full \(2 of 2\)/);
      expect((await service.listDormitories(schoolId, admin)).find((row) => row.id === ids.boysDorm)).toMatchObject({ occupied: 2, capacity: 2, wardenName: "Warden A" });
    });

    it("keeps one open placement per pupil and a dated history", async () => {
      const tomorrow = isoDay(1);
      await expect(service.place(schoolId, admin, { studentId: pupil.kofi, type: "DAY", effectiveFrom: isoDay(-5) })).rejects.toThrow(/current placement began/);
      await service.place(schoolId, admin, { studentId: pupil.kofi, type: "DAY", effectiveFrom: tomorrow });
      const history = await service.history(schoolId, admin, pupil.kofi);
      expect(history.map((row) => [row.type, row.effectiveFrom, row.effectiveTo])).toEqual([["DAY", tomorrow, null], ["BOARDER", isoDay(), isoDay()]]);
      // The partial unique index is the last line of defence against two open placements.
      await expect(db.residencyPlacement.create({ data: { schoolId, studentId: pupil.kofi, type: "DAY", effectiveFrom: new Date(), createdById: admin.id } })).rejects.toThrow();
    });

    it("blocks shrinking or deactivating a dormitory that still has residents", async () => {
      await expect(service.updateDormitory(schoolId, admin, ids.boysDorm, { capacity: 1 })).rejects.toThrow(/capacity cannot be below/);
      await expect(service.updateDormitory(schoolId, admin, ids.boysDorm, { isActive: false })).rejects.toThrow(/Move the current residents out/);
      await expect(service.updateDormitory(schoolId, admin, ids.boysDorm, { gender: "GIRLS" })).rejects.toThrow(/gender cannot change/);
    });

    it("frees a bed when a pupil moves to day status, so the dormitory has room again", async () => {
      const dorm = (await service.listDormitories(schoolId, admin)).find((row) => row.id === ids.boysDorm)!;
      expect(dorm.occupied).toBe(2); // kofi's day placement starts tomorrow, so he still sleeps here today
      await service.place(schoolId, admin, { studentId: pupil.ama, type: "BOARDER", dormitoryId: ids.girlsDorm, effectiveFrom: isoDay() });
      expect((await service.residents(schoolId, admin, { dormitoryId: ids.girlsDorm })).map((row) => row.studentId)).toEqual([pupil.ama]);
    });
  });

  describe("exeats", () => {
    let exeatId = "";

    it("only boarders may request leave, and leave windows may not overlap", async () => {
      const window = { departAt: hours(2), expectedReturnAt: hours(30) };
      await expect(service.requestExeat(schoolId, admin, { studentId: pupil.nogender, type: "EXEAT", reason: "Family event", ...window })).rejects.toThrow(/boards on the departure date/);
      const created = await service.requestExeat(schoolId, admin, { studentId: pupil.yaw, type: "EXEAT", reason: "Family event", ...window });
      exeatId = created.id;
      expect(created.status).toBe("REQUESTED");
      await expect(service.requestExeat(schoolId, admin, { studentId: pupil.yaw, type: "OTHER", reason: "Another request", departAt: hours(10), expectedReturnAt: hours(40) })).rejects.toThrow(/overlapping/);
    });

    it("needs a second person to decide, except for the headteacher", async () => {
      await expect(service.decide(schoolId, admin, exeatId, { approve: true })).rejects.toThrow(/Another person must decide/);
      // A rejection must carry a reason; the controller's schema enforces it before the service runs.
      expect(decideExeatSchema.safeParse({ approve: false }).success).toBe(false);
      expect(decideExeatSchema.safeParse({ approve: false, note: "Exams that week" }).success).toBe(true);
      const approved = await service.decide(schoolId, head, exeatId, { approve: true, note: "Guardian called the school" });
      expect(approved).toMatchObject({ status: "APPROVED", decidedById: head.id });
      await expect(service.decide(schoolId, head, exeatId, { approve: true })).rejects.toThrow(/cannot become/);
    });

    it("signs a pupil out only after approval and shows them as overdue once late", async () => {
      await expect(service.markReturned(schoolId, admin, exeatId, {})).rejects.toThrow(/cannot become/);
      const out = await service.signOut(schoolId, admin, exeatId, { guardianConfirmed: true, escortName: "Mr Boateng" });
      expect(out).toMatchObject({ status: "SIGNED_OUT", escortName: "Mr Boateng" });
      expect(out.guardianConfirmedAt).toBeInstanceOf(Date);
      expect((await service.listExeats(schoolId, admin, { overdueOnly: true }))).toHaveLength(0);
      await db.boardingExeat.update({ where: { id: exeatId }, data: { departAt: new Date(Date.now() - 5 * 3_600_000), expectedReturnAt: new Date(Date.now() - 3_600_000) } });
      const overdue = await service.listExeats(schoolId, admin, { overdueOnly: true });
      expect(overdue.map((row) => [row.id, row.overdue, row.studentName])).toEqual([[exeatId, true, "yaw Boateng"]]);
      expect((await service.overview(schoolId, admin)).exeats).toMatchObject({ signedOut: 1, overdue: 1 });
    });

    it("refuses to end a placement while the pupil is away, then records the return", async () => {
      const placement = (await service.residents(schoolId, admin, { dormitoryId: ids.boysDorm })).find((row) => row.studentId === pupil.yaw)!;
      await expect(service.endPlacement(schoolId, admin, placement.placementId, { effectiveTo: isoDay() })).rejects.toThrow(/signed out on leave/);
      const back = await service.markReturned(schoolId, wardenA, exeatId, { note: "Back and well" });
      expect(back).toMatchObject({ status: "RETURNED", receivedById: wardenA.id });
      expect(await service.listExeats(schoolId, admin, { overdueOnly: true })).toHaveLength(0);
    });

    it("rejects, cancels and double-submits cleanly", async () => {
      const next = await service.requestExeat(schoolId, wardenA, { studentId: pupil.yaw, type: "WEEKEND_LEAVE", reason: "Weekend at home", departAt: hours(48), expectedReturnAt: hours(72) });
      await expect(service.decide(schoolId, wardenA, next.id, { approve: true })).rejects.toThrow(/Another person must decide/);
      const rejected = await service.decide(schoolId, head, next.id, { approve: false, note: "Exams that week" });
      expect(rejected.status).toBe("REJECTED");
      await expect(service.cancel(schoolId, head, next.id, { reason: "No longer needed" })).rejects.toThrow(/cannot become/);
      const another = await service.requestExeat(schoolId, wardenA, { studentId: pupil.yaw, type: "OTHER", reason: "Dentist visit", departAt: hours(100), expectedReturnAt: hours(104) });
      expect((await service.cancel(schoolId, head, another.id, { reason: "Rescheduled" })).status).toBe("CANCELLED");
    });
  });

  describe("warden scoping", () => {
    it("shows a warden only their own dormitory, residents and exeats", async () => {
      expect((await service.listDormitories(schoolId, wardenA)).map((row) => row.id)).toEqual([ids.boysDorm]);
      expect((await service.listDormitories(schoolId, wardenB)).map((row) => row.id)).toEqual([ids.girlsDorm]);
      await expect(service.residents(schoolId, wardenA, { dormitoryId: ids.girlsDorm })).rejects.toThrow(/not the warden/);
      expect((await service.residents(schoolId, wardenA, {})).every((row) => row.dormitoryId === ids.boysDorm)).toBe(true);
      expect((await service.listExeats(schoolId, wardenB, {}))).toHaveLength(0);
      await expect(service.history(schoolId, wardenB, pupil.yaw)).rejects.toThrow(/not the warden/);
    });

    it("keeps teachers who are not wardens, and other roles, out", async () => {
      await expect(service.overview(schoolId, otherTeacher)).rejects.toThrow(/not the warden of any dormitory/);
      await expect(service.overview(schoolId, { id: "x", role: "accountant" })).rejects.toThrow(/managers and dormitory wardens/);
      await expect(service.requestExeat(schoolId, wardenB, { studentId: pupil.yaw, type: "EXEAT", reason: "Not my dorm", departAt: hours(200), expectedReturnAt: hours(210) })).rejects.toThrow(/not the warden/);
    });
  });

  describe("roll call", () => {
    it("lists residents, accounts for everyone and can be amended", async () => {
      const query = { dormitoryId: ids.boysDorm, date: isoDay(), session: "EVENING" as const };
      const sheet = await service.rollCallSheet(schoolId, wardenA, query);
      expect(sheet.residents.map((row) => row.studentId).sort()).toEqual([pupil.kofi, pupil.yaw].sort());
      expect(sheet.taken).toBeNull();

      await expect(service.saveRollCall(schoolId, wardenA, { ...query, entries: [{ studentId: pupil.kofi, status: "PRESENT" }] })).rejects.toThrow(/Account for every resident/);
      await expect(service.saveRollCall(schoolId, wardenA, { ...query, entries: [{ studentId: pupil.kofi, status: "PRESENT" }, { studentId: pupil.yaw, status: "PRESENT" }, { studentId: pupil.ama, status: "PRESENT" }] })).rejects.toThrow(/Account for every resident/);
      await expect(service.saveRollCall(schoolId, wardenB, { ...query, entries: [{ studentId: pupil.kofi, status: "PRESENT" }] })).rejects.toThrow(/not the warden/);

      const saved = await service.saveRollCall(schoolId, wardenA, { ...query, entries: [{ studentId: pupil.kofi, status: "PRESENT" }, { studentId: pupil.yaw, status: "ABSENT", note: "Not in bed" }] });
      expect(saved.absent).toEqual([pupil.yaw]);
      const amended = await service.saveRollCall(schoolId, wardenA, { ...query, entries: [{ studentId: pupil.kofi, status: "PRESENT" }, { studentId: pupil.yaw, status: "SICKBAY" }] });
      expect(amended.absent).toEqual([]);
      expect(await db.boardingRollCallEntry.count({ where: { rollCallId: saved.id } })).toBe(2);
      expect((await service.rollCallSheet(schoolId, wardenA, query)).residents.find((row) => row.studentId === pupil.yaw)?.recorded).toMatchObject({ status: "SICKBAY" });
    });

    it("expects a pupil who is signed out to be ON_EXEAT and refuses future dates", async () => {
      // He boards from today, so "an hour ago" must not reach back into yesterday just after midnight UTC.
      const departAt = new Date(Math.max(Date.now() - 3_600_000, Date.parse(`${isoDay()}T00:00:00.000Z`))).toISOString();
      const leave = await service.requestExeat(schoolId, head, { studentId: pupil.kofi, type: "MEDICAL", reason: "Hospital review", departAt, expectedReturnAt: hours(20) });
      await service.decide(schoolId, admin, leave.id, { approve: true });
      await service.signOut(schoolId, admin, leave.id, { guardianConfirmed: true });
      // Control the sign-out time so the test does not depend on the clock: roll calls are judged at
      // 06:00 / 18:00 / 21:00 UTC, so leaving at 01:00 UTC means away for all of today's sessions.
      const startOfDay = new Date(`${isoDay()}T00:00:00.000Z`);
      await db.boardingExeat.update({ where: { id: leave.id }, data: { signedOutAt: new Date(startOfDay.getTime() + 3_600_000) } });
      const night = { dormitoryId: ids.boysDorm, date: isoDay(), session: "NIGHT" as const };
      const sheet = await service.rollCallSheet(schoolId, head, night);
      expect(sheet.residents.find((row) => row.studentId === pupil.kofi)?.suggested).toBe("ON_EXEAT");
      expect(sheet.residents.find((row) => row.studentId === pupil.yaw)?.suggested).toBeNull();
      // Leaving at 22:00 UTC is after the 21:00 night session, so he was still in the dormitory then.
      await db.boardingExeat.update({ where: { id: leave.id }, data: { signedOutAt: new Date(startOfDay.getTime() + 22 * 3_600_000) } });
      expect((await service.rollCallSheet(schoolId, head, night)).residents.find((row) => row.studentId === pupil.kofi)?.suggested).toBeNull();
      await expect(service.rollCallSheet(schoolId, head, { dormitoryId: ids.boysDorm, date: isoDay(2), session: "NIGHT" })).rejects.toThrow(/future date/);
    });
  });
});
