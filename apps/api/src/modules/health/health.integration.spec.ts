import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { HealthActor, HealthService } from "./health.service.js";

vi.mock("../../env.js", () => ({ env: {} }));
const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => {
  try {
    return /test/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
})();

describe.skipIf(!enabled)("health and sickbay (PostgreSQL)", { timeout: 60000 }, () => {
  let db: PrismaClient;
  let service: HealthService;
  const key = "health-" + Date.now().toString(36);
  let schoolId = "";
  let classA = "";
  let classB = "";
  const pupil: Record<"ama" | "kofi" | "esi", string> = { ama: "", kofi: "", esi: "" };
  const nurse: HealthActor = { id: key + "-nurse", role: "staff" };
  const receptionist: HealthActor = { id: key + "-recep", role: "staff" };
  const head: HealthActor = { id: key + "-head", role: "headteacher" };
  const owner: HealthActor = { id: key + "-owner", role: "owner" };
  const admin: HealthActor = { id: key + "-admin", role: "admin" };
  const teacher: HealthActor = { id: key + "-teacher", role: "teacher" };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = (await import("../../prisma/prisma.client.js")).prisma;
    const { HealthService: Service } = await import("./health.service.js");
    service = new Service({ client: db } as never, { getTaughtClassIds: async () => [classA] } as never);

    const people = [nurse, receptionist, head, owner, admin, teacher].map((actor) => actor.id);
    await db.user.createMany({ data: [...people, ...["ama", "kofi", "esi"].map((n) => `${key}-${n}`)].map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })) });
    await db.organization.create({ data: { id: key, slug: key, name: key } });
    schoolId = (await db.school.create({ data: { organizationId: key, name: key, code: key.toUpperCase(), subdomain: key } })).id;
    classA = (await db.class.create({ data: { schoolId, name: "Class A", level: "P5", order: 5 } })).id;
    classB = (await db.class.create({ data: { schoolId, name: "Class B", level: "P6", order: 6 } })).id;
    for (const [actor, type, n] of [[nurse, "NURSE", "1"], [receptionist, "RECEPTIONIST", "2"]] as const) {
      await db.staff.create({ data: { school: { connect: { id: schoolId } }, staffId: n, staffType: type, profile: { create: { userId: actor.id, firstName: type, lastName: "Staff" } } } });
    }
    for (const [name, classId, last] of [["ama", classA, "Owusu"], ["kofi", classA, "Mensah"], ["esi", classB, "Asante"]] as const) {
      const profile = await db.userProfile.create({ data: { userId: `${key}-${name}`, firstName: name, lastName: last } });
      pupil[name] = (await db.student.create({ data: { schoolId, profileId: profile.id, studentId: `${key}-${name}`, classId, outstandingBalance: new Prisma.Decimal("0") } })).id;
    }
  });

  afterAll(async () => {
    if (!db || !schoolId) return;
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = 'replica'");
      await tx.sickbayMedication.deleteMany({ where: { visit: { schoolId } } });
      await tx.sickbayVisit.deleteMany({ where: { schoolId } });
      await tx.studentHealthCondition.deleteMany({ where: { schoolId } });
      await tx.studentHealthProfile.deleteMany({ where: { schoolId } });
      await tx.auditLog.deleteMany({ where: { schoolId } });
      await tx.student.deleteMany({ where: { schoolId } });
      await tx.staff.deleteMany({ where: { schoolId } });
      await tx.class.deleteMany({ where: { schoolId } });
      await tx.userProfile.deleteMany({ where: { userId: { startsWith: key } } });
      await tx.school.deleteMany({ where: { id: schoolId } });
      await tx.organization.deleteMany({ where: { id: key } });
      await tx.user.deleteMany({ where: { id: { startsWith: key } } });
    });
    await db.$disconnect();
  });

  const profile = (consentFirstAid: boolean, consentReferral = false) => ({ bloodGroup: "O+" as const, physicianName: "Dr Mensah", consentFirstAid, consentReferral, notes: "Private clinical note" });

  describe("who may do what", () => {
    it("refuses admin, other staff and non-clinical roles outright", async () => {
      await expect(service.overview(schoolId, admin)).rejects.toThrow(/nurse and school leadership/);
      await expect(service.overview(schoolId, receptionist)).rejects.toThrow(/nurse and school leadership/);
      await expect(service.overview(schoolId, { id: "x", role: "accountant" })).rejects.toThrow(/nurse and school leadership/);
      await expect(service.studentRecord(schoolId, { id: "x", role: "guardian" }, pupil.ama)).rejects.toThrow(/nurse and school leadership/);
    });
    it("lets the owner and headteacher read but not write, and teachers see neither", async () => {
      await expect(service.overview(schoolId, owner)).resolves.toBeTruthy();
      await expect(service.studentRecord(schoolId, head, pupil.ama)).resolves.toBeTruthy();
      await expect(service.upsertProfile(schoolId, head, pupil.ama, profile(true))).rejects.toThrow(/Only the school nurse/);
      await expect(service.createVisit(schoolId, owner, { studentId: pupil.ama, complaint: "Headache" })).rejects.toThrow(/Only the school nurse/);
      await expect(service.studentRecord(schoolId, teacher, pupil.ama)).rejects.toThrow(/medical alerts only/);
      await expect(service.listVisits(schoolId, teacher, {})).rejects.toThrow(/medical alerts only/);
    });
  });

  describe("profile, conditions and teacher alerts", () => {
    it("records guardian consent and stamps it only when the consent changes", async () => {
      const first = await service.upsertProfile(schoolId, nurse, pupil.ama, profile(true));
      expect(first).toMatchObject({ consentFirstAid: true, consentRecordedById: nurse.id });
      const stamped = first.consentRecordedAt!;
      const again = await service.upsertProfile(schoolId, nurse, pupil.ama, { ...profile(true), notes: "Updated note" });
      expect(again.consentRecordedAt).toEqual(stamped);
      const changed = await service.upsertProfile(schoolId, nurse, pupil.ama, profile(true, true));
      expect(changed.consentRecordedAt!.getTime()).toBeGreaterThanOrEqual(stamped.getTime());
      expect(changed.consentReferral).toBe(true);
    });

    it("keeps conditions as history and rejects an active duplicate", async () => {
      const allergy = await service.addCondition(schoolId, nurse, pupil.ama, { kind: "ALLERGY", name: "Penicillin", severity: "SEVERE", actionPlan: "Call the nurse; use the auto-injector", showToTeachers: true });
      await expect(service.addCondition(schoolId, nurse, pupil.ama, { kind: "ALLERGY", name: "penicillin", severity: "MILD", showToTeachers: false })).rejects.toThrow(/already recorded/);
      await service.addCondition(schoolId, nurse, pupil.ama, { kind: "CONDITION", name: "Asthma", severity: "MODERATE", actionPlan: "Inhaler in the bag", showToTeachers: true });
      await service.addCondition(schoolId, nurse, pupil.ama, { kind: "CONDITION", name: "Private matter", severity: "MILD", showToTeachers: false });
      await service.addCondition(schoolId, nurse, pupil.esi, { kind: "ALLERGY", name: "Peanuts", severity: "SEVERE", showToTeachers: true });
      const ended = await service.updateCondition(schoolId, nurse, allergy.id, { end: true });
      expect(ended).toMatchObject({ isActive: false });
      await expect(service.updateCondition(schoolId, nurse, allergy.id, { severity: "MILD" })).rejects.toThrow(/ended condition/);
      await service.addCondition(schoolId, nurse, pupil.ama, { kind: "ALLERGY", name: "Penicillin", severity: "SEVERE", actionPlan: "Call the nurse", showToTeachers: true });
    });

    it("shows a teacher only flagged conditions for classes they teach, with no clinical notes", async () => {
      const alerts = await service.alerts(schoolId, teacher);
      expect(alerts.map((row) => row.studentId)).toEqual([pupil.ama]);
      expect(alerts[0]!.conditions.map((c) => c.name).sort()).toEqual(["Asthma", "Penicillin"]);
      expect(JSON.stringify(alerts)).not.toMatch(/Private|clinical note|Dr Mensah|consent/i);
      await expect(service.alerts(schoolId, teacher, classB)).rejects.toThrow(/do not teach/);
      const asNurse = await service.alerts(schoolId, nurse, classB);
      expect(asNurse.map((row) => row.studentId)).toEqual([pupil.esi]);
    });
  });

  describe("sickbay visits", () => {
    let visitId = "";
    let kofiVisit = "";

    it("opens a visit, refuses a future date, and updates it while open", async () => {
      await expect(service.createVisit(schoolId, nurse, { studentId: pupil.ama, complaint: "Headache", visitedAt: new Date(Date.now() + 3_600_000).toISOString() })).rejects.toThrow(/future/);
      const visit = await service.createVisit(schoolId, nurse, { studentId: pupil.ama, complaint: "Headache and dizziness", temperatureC: 38.4, pulseBpm: 96 });
      visitId = visit.id;
      expect(visit).toMatchObject({ status: "OPEN", temperatureC: 38.4, outcome: null });
      const updated = await service.updateVisit(schoolId, nurse, visitId, { assessment: "Mild fever", weightKg: 41.5 });
      expect(updated).toMatchObject({ assessment: "Mild fever", weightKg: 41.5 });
    });

    it("blocks a dose that matches an allergy unless a reason is given, and records the override", async () => {
      await expect(service.addMedication(schoolId, nurse, visitId, { drugName: "Penicillin V 250mg", dose: "1 tablet" })).rejects.toThrow(/Recorded allergy: Penicillin/);
      const safe = await service.addMedication(schoolId, nurse, visitId, { drugName: "Paracetamol", dose: "500mg", route: "oral" });
      expect(safe.overrideReason).toBeNull();
      const overridden = await service.addMedication(schoolId, nurse, visitId, { drugName: "Penicillin V", dose: "1 tablet", overrideReason: "Not the recorded allergen form; doctor advised by phone" });
      expect(overridden.overrideReason).toMatch(/doctor advised/);
    });

    it("blocks any dose for a pupil with no recorded first-aid consent", async () => {
      kofiVisit = (await service.createVisit(schoolId, nurse, { studentId: pupil.kofi, complaint: "Stomach ache" })).id;
      await expect(service.addMedication(schoolId, nurse, kofiVisit, { drugName: "Antacid", dose: "10ml" })).rejects.toThrow(/No guardian consent for first aid/);
      await expect(service.addMedication(schoolId, nurse, kofiVisit, { drugName: "Antacid", dose: "10ml", overrideReason: "Guardian consented by phone to the nurse" })).resolves.toBeTruthy();
    });

    it("requires the guardian to be told before sending a pupil home, then closes permanently", async () => {
      await expect(service.closeVisit(schoolId, nurse, visitId, { outcome: "SENT_HOME" })).rejects.toThrow(/guardian was told/);
      const notified = await service.notifyGuardian(schoolId, nurse, visitId, { via: "PHONE" });
      expect(notified.guardianNotifiedAt).toBeInstanceOf(Date);
      const closed = await service.closeVisit(schoolId, nurse, visitId, { outcome: "SENT_HOME", followUpOn: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10) });
      expect(closed).toMatchObject({ status: "CLOSED", outcome: "SENT_HOME" });
      await expect(service.updateVisit(schoolId, nurse, visitId, { treatment: "Edited later" })).rejects.toThrow(/permanent record/);
      await expect(service.addMedication(schoolId, nurse, visitId, { drugName: "Paracetamol", dose: "500mg" })).rejects.toThrow(/permanent record/);
      await expect(service.closeVisit(schoolId, nurse, visitId, { outcome: "RETURNED_TO_CLASS" })).rejects.toThrow(/permanent record/);
    });

    it("never blocks an emergency and reports on the day's activity", async () => {
      const closed = await service.closeVisit(schoolId, nurse, kofiVisit, { outcome: "EMERGENCY" });
      expect(closed.outcome).toBe("EMERGENCY");
      const overview = await service.overview(schoolId, head);
      expect(overview).toMatchObject({ openVisits: 0, visitsToday: 2, pupilsWithSevereConditions: 2, followUpsThisWeek: 1 });
      expect((await service.listVisits(schoolId, owner, { status: "CLOSED" })).map((row) => row.studentName).sort()).toEqual(["ama Owusu", "kofi Mensah"]);
    });
  });

  describe("audit and database guard rails", () => {
    it("logs who opened a record, and keeps clinical content out of the audit log", async () => {
      const before = await db.auditLog.count({ where: { schoolId, action: "HEALTH_RECORD_VIEWED" } });
      await service.studentRecord(schoolId, head, pupil.ama);
      await service.studentRecord(schoolId, nurse, pupil.ama);
      expect(await db.auditLog.count({ where: { schoolId, action: "HEALTH_RECORD_VIEWED", entityId: pupil.ama } })).toBe(before + 2);
      const everything = JSON.stringify((await db.auditLog.findMany({ where: { schoolId }, select: { newValues: true, entityType: true } })));
      for (const secret of ["Headache", "Penicillin", "Asthma", "Private clinical note", "Mild fever", "Paracetamol"]) expect(everything).not.toContain(secret);
      expect(await db.auditLog.count({ where: { schoolId, newValues: { path: ["event"], equals: "MEDICATION_GIVEN_WITH_OVERRIDE" } } })).toBe(2);
    });

    it("rejects impossible rows at the database", async () => {
      const base = { schoolId, studentId: pupil.esi, complaint: "x", attendedById: nurse.id };
      await expect(db.sickbayVisit.create({ data: { ...base, temperatureC: 4.5 } })).rejects.toThrow();
      await expect(db.sickbayVisit.create({ data: { ...base, status: "CLOSED" } })).rejects.toThrow();
      await expect(db.studentHealthProfile.create({ data: { schoolId, studentId: pupil.esi, bloodGroup: "Z+", consentFirstAid: false, consentReferral: false, updatedById: nurse.id } })).rejects.toThrow();
    });
  });
});
