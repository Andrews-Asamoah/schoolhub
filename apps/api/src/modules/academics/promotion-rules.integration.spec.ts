import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";
import { STARTER_PROMOTION_RULE_CONFIG, type PromotionRecommendation, type PromotionRuleConfig } from "@schoolhub/shared";
import type { AcademicRolloverService } from "./academic-rollover.service.js";
import type { PromotionRulesService } from "./promotion-rules.service.js";
import type { RolloverPlan } from "./rollover-policy.js";

vi.mock("../../env.js", () => ({ env: {} }));
const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => {
  try {
    return /test/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
})();

describe.skipIf(!enabled)("promotion rules (PostgreSQL)", { timeout: 60000 }, () => {
  let db: PrismaClient;
  let rules: PromotionRulesService;
  let rollover: AcademicRolloverService;
  const run = "promo-" + Date.now().toString(36);
  const actor = run + "-actor";
  const ids = { school: "", oldYear: "", newYear: "", oldTerm: "", newTerm: "", p5: "", p6: "", p5Repeat: "", jhs3: "", maths: "", english: "", art: "", template: "" };
  const pupils: Record<"strong" | "weak" | "missing" | "graduate", string> = { strong: "", weak: "", missing: "", graduate: "" };
  const scoreIds: string[] = [];

  const rule = (patch: Partial<PromotionRuleConfig> = {}): PromotionRuleConfig => ({
    ...STARTER_PROMOTION_RULE_CONFIG,
    passMark: 50,
    minOverallAverage: 50,
    borderlineMargin: 2,
    failureOutcome: "REPEAT",
    ...patch,
  });
  const years = () => ({ fromYearId: ids.oldYear, fromTermId: ids.oldTerm, toYearId: ids.newYear });

  async function score(studentId: string, subjectId: string, percentage: number) {
    const row = await db.assessmentScore.create({
      data: { studentId, subjectId, termId: ids.oldTerm, templateId: ids.template, totalScore: percentage, percentage, status: "SUBMITTED" },
    });
    scoreIds.push(row.id);
    return row.id;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { prisma } = await import("../../prisma/prisma.client.js");
    db = prisma;
    const { PromotionRulesService: Rules } = await import("./promotion-rules.service.js");
    const { AcademicRolloverService: Rollover } = await import("./academic-rollover.service.js");
    rules = new Rules({ client: db } as never);
    rollover = new Rollover({ client: db } as never);

    const userIds = [actor, ...["strong", "weak", "missing", "graduate"].map((n) => `${run}-${n}`)];
    await db.user.createMany({ data: userIds.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })) });
    await db.organization.create({ data: { id: run, slug: run, name: run } });
    ids.school = (await db.school.create({ data: { organizationId: run, name: run, code: run.toUpperCase(), subdomain: run } })).id;
    const school = ids.school;
    ids.oldYear = (await db.academicYear.create({ data: { schoolId: school, name: "2024/25", startDate: new Date("2024-09-01"), endDate: new Date("2025-07-31"), isCurrent: true } })).id;
    ids.newYear = (await db.academicYear.create({ data: { schoolId: school, name: "2025/26", startDate: new Date("2025-09-01"), endDate: new Date("2026-07-31") } })).id;
    ids.oldTerm = (await db.term.create({ data: { academicYearId: ids.oldYear, name: "Term 3", termNumber: 3, startDate: new Date("2025-05-01"), endDate: new Date("2025-07-31"), isCurrent: true } })).id;
    ids.newTerm = (await db.term.create({ data: { academicYearId: ids.newYear, name: "Term 1", termNumber: 1, startDate: new Date("2025-09-01"), endDate: new Date("2025-12-15") } })).id;
    ids.p6 = (await db.class.create({ data: { schoolId: school, academicYearId: ids.newYear, name: "Primary 6", level: "P6", order: 6, capacity: 10 } })).id;
    ids.p5Repeat = (await db.class.create({ data: { schoolId: school, academicYearId: ids.newYear, name: "Primary 5 (new)", level: "P5", order: 5, capacity: 10 } })).id;
    ids.p5 = (await db.class.create({ data: { schoolId: school, academicYearId: ids.oldYear, name: "Primary 5", level: "P5", order: 5, nextPromotionClassId: ids.p6 } })).id;
    ids.jhs3 = (await db.class.create({ data: { schoolId: school, academicYearId: ids.oldYear, name: "JHS 3", level: "JHS3", order: 9, isGraduatingClass: true } })).id;
    ids.maths = (await db.subject.create({ data: { schoolId: school, name: "Mathematics", code: run + "M" } })).id;
    ids.english = (await db.subject.create({ data: { schoolId: school, name: "English", code: run + "E" } })).id;
    ids.art = (await db.subject.create({ data: { schoolId: school, name: "Art", code: run + "A" } })).id;
    for (const classId of [ids.p5, ids.jhs3]) {
      await db.classSubject.createMany({
        data: [
          { classId, subjectId: ids.maths }, { classId, subjectId: ids.english },
          ...(classId === ids.p5 ? [{ classId, subjectId: ids.art, isCompulsory: false }] : []),
        ],
      });
    }
    const grading = await db.gradingSystem.create({ data: { schoolId: school, name: "Std", code: run + "G" } });
    ids.template = (await db.assessmentTemplate.create({ data: { schoolId: school, gradingSystemId: grading.id, name: "Term total", category: "TERMLY" } })).id;

    for (const key of Object.keys(pupils) as (keyof typeof pupils)[]) {
      const profile = await db.userProfile.create({ data: { userId: `${run}-${key}`, firstName: key, lastName: "Pupil" } });
      const classId = key === "graduate" ? ids.jhs3 : ids.p5;
      const student = await db.student.create({ data: { schoolId: school, profileId: profile.id, studentId: `${run}-${key}`, classId, outstandingBalance: new Prisma.Decimal("0") } });
      pupils[key] = student.id;
      await db.enrollment.create({ data: { studentId: student.id, classId, academicYearId: ids.oldYear, termId: ids.oldTerm, effectiveFrom: new Date("2025-05-01") } });
    }
    for (const [studentId, marks] of [
      [pupils.strong, [70, 65, 60]],
      [pupils.weak, [30, 35, 40]],
      [pupils.missing, [80, null, 70]],
      [pupils.graduate, [75, 72, null]],
    ] as const) {
      const subjects = [ids.maths, ids.english, ids.art];
      for (const [index, mark] of marks.entries()) if (mark !== null) await score(studentId, subjects[index]!, mark);
    }
  });

  afterAll(async () => {
    if (!db || !ids.school) return;
    const school = ids.school;
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = 'replica'");
      await tx.promotionRuleRun.deleteMany({ where: { schoolId: school } });
      await tx.promotionRuleSet.deleteMany({ where: { schoolId: school } });
      await tx.promotionRecord.deleteMany({ where: { schoolId: school } });
      await tx.academicRolloverBatch.deleteMany({ where: { schoolId: school } });
      await tx.auditLog.deleteMany({ where: { schoolId: school } });
      await tx.assessmentScore.deleteMany({ where: { templateId: ids.template } });
      await tx.assessmentTemplate.deleteMany({ where: { schoolId: school } });
      await tx.gradingSystem.deleteMany({ where: { schoolId: school } });
      await tx.enrollment.deleteMany({ where: { academicYear: { schoolId: school } } });
      await tx.student.deleteMany({ where: { schoolId: school } });
      await tx.userProfile.deleteMany({ where: { userId: { startsWith: run } } });
      await tx.classSubject.deleteMany({ where: { class: { schoolId: school } } });
      await tx.class.deleteMany({ where: { schoolId: school } });
      await tx.subject.deleteMany({ where: { schoolId: school } });
      await tx.term.deleteMany({ where: { academicYear: { schoolId: school } } });
      await tx.academicYear.deleteMany({ where: { schoolId: school } });
      await tx.school.deleteMany({ where: { id: school } });
      await tx.organization.deleteMany({ where: { id: run } });
      await tx.user.deleteMany({ where: { id: { startsWith: run } } });
    });
    await db.$disconnect();
  });

  const outcomes = (results: unknown) =>
    Object.fromEntries((results as PromotionRecommendation[]).map((row) => [row.studentId, row.outcome]));

  let draftId = "";
  let activeRunId = "";

  it("manages a draft: one draft per name, editable only while a draft", async () => {
    const draft = await rules.create(ids.school, actor, { name: "Primary progression", config: rule() });
    draftId = draft.id;
    expect(draft).toMatchObject({ version: 1, status: "DRAFT" });
    await expect(rules.create(ids.school, actor, { name: "primary PROGRESSION", config: rule() })).rejects.toThrow(/draft of this rule set already exists/);
    await expect(rules.create(ids.school, actor, { name: "Bad subjects", config: rule({ coreSubjects: { source: "SELECTED_SUBJECTS", subjectIds: ["nope"], maxFailures: 0 } }) })).rejects.toThrow(/do not exist/);
    const edited = await rules.update(ids.school, actor, draftId, { description: "Pilot rules" });
    expect(edited.description).toBe("Pilot rules");
  });

  it("previews a draft but refuses to build a rollover from it", async () => {
    const preview = await rules.dryRun(ids.school, actor, draftId, years());
    expect(preview.preview).toBe(true);
    expect(outcomes(preview.results)).toEqual({
      [pupils.strong]: "PROMOTE", [pupils.weak]: "REPEAT", [pupils.missing]: "REVIEW", [pupils.graduate]: "GRADUATE",
    });
    await expect(rules.rolloverDraft(ids.school, preview.id)).rejects.toThrow(/draft rule set/);
  });

  it("activates, freezes the configuration and keeps a single active version", async () => {
    const active = await rules.activate(ids.school, actor, draftId);
    expect(active.status).toBe("ACTIVE");
    expect(active.configHash).toMatch(/^[0-9a-f]{64}$/);
    await expect(rules.update(ids.school, actor, draftId, { description: "Changed" })).rejects.toThrow(/Only a draft/);
    await expect(rules.remove(ids.school, actor, draftId)).rejects.toThrow(/Only a draft/);

    const v2 = await rules.create(ids.school, actor, { name: "Primary progression", config: rule({ passMark: 45 }) });
    expect(v2.version).toBe(2);
    await rules.activate(ids.school, actor, v2.id);
    const statuses = (await rules.list(ids.school)).map((row) => `${row.version}:${row.status}`).sort();
    expect(statuses).toEqual(["1:RETIRED", "2:ACTIVE"]);
    // Return to the strict rules for the rest of the flow.
    const v3 = await rules.create(ids.school, actor, { name: "Primary progression", config: rule() });
    await rules.activate(ids.school, actor, v3.id);
    draftId = v3.id;
  });

  it("recommends per pupil with explanations and the right destinations", async () => {
    const result = await rules.dryRun(ids.school, actor, draftId, years());
    activeRunId = result.id;
    expect(result.preview).toBe(false);
    expect(result.summary).toMatchObject({ total: 4, needsReview: 1, byOutcome: { PROMOTE: 1, REPEAT: 1, REVIEW: 1, GRADUATE: 1 } });
    const rows = new Map((result.results as unknown as PromotionRecommendation[]).map((row) => [row.studentId, row]));
    expect(rows.get(pupils.strong)).toMatchObject({ outcome: "PROMOTE", suggestedToClassId: ids.p6 });
    expect(rows.get(pupils.weak)).toMatchObject({ outcome: "REPEAT", suggestedToClassId: ids.p5Repeat });
    expect(rows.get(pupils.missing)?.missingSubjects).toEqual(["English"]);
    expect(rows.get(pupils.weak)?.reasons.join(" ")).toMatch(/core subject/i);
    // The same inputs always hash the same.
    const again = await rules.dryRun(ids.school, actor, draftId, years());
    expect(again.inputHash).toBe(result.inputHash);
  });

  it("serves a run one filtered page at a time instead of all pupils at once", async () => {
    const promoted = await rules.getRun(ids.school, activeRunId, { outcome: "PROMOTE" });
    expect(promoted).toMatchObject({ resultCount: 1, offset: 0 });
    expect(outcomes(promoted.results)).toEqual({ [pupils.strong]: "PROMOTE" });
    const second = await rules.getRun(ids.school, activeRunId, { limit: 2, offset: 2 });
    expect(second.results).toHaveLength(2);
    expect(second.resultCount).toBe(4);
    // The page size is capped, and an offset past the end is simply empty.
    expect((await rules.getRun(ids.school, activeRunId, { limit: 100_000 })).limit).toBe(500);
    expect((await rules.getRun(ids.school, activeRunId, { offset: 50 })).results).toEqual([]);
    // The summary is always whole-run, whatever page is requested.
    expect(promoted.summary).toMatchObject({ total: 4 });
  });

  it("builds a rollover draft that leaves undecided pupils for a person", async () => {
    const draft = await rules.rolloverDraft(ids.school, activeRunId);
    expect(draft.policy.ruleRunId).toBe(activeRunId);
    expect(draft.toTermId).toBe(ids.newTerm);
    expect(draft.decisions.map((row) => row.studentId).sort()).toEqual([pupils.strong, pupils.weak, pupils.graduate].sort());
    expect(draft.decisions.find((row) => row.studentId === pupils.graduate)).toMatchObject({ action: "GRADUATED", toClassId: null });
    expect(draft.unresolved.map((row) => row.studentId)).toEqual([pupils.missing]);
    expect(draft.recommendations).toHaveLength(4);
    expect(draft.recommendations.find((row) => row.studentId === pupils.missing)?.outcome).toBe("REVIEW");
    expect(JSON.stringify(draft.recommendations)).not.toMatch(/Meets every rule|reasons|checks/);
    for (const row of draft.decisions) expect(row.reason.length).toBeGreaterThanOrEqual(10);
  });

  describe("rollover enforcement", () => {
    const plan = async (override?: (decisions: RolloverPlan["decisions"]) => void): Promise<RolloverPlan> => {
      const draft = await rules.rolloverDraft(ids.school, activeRunId);
      const decisions: RolloverPlan["decisions"] = [
        ...draft.decisions,
        { studentId: pupils.missing, action: "PROMOTED", toClassId: ids.p6, reason: "Result recovered from the teacher's records; reviewed." },
      ];
      override?.(decisions);
      return {
        fromYearId: draft.fromYearId, fromTermId: draft.fromTermId, toYearId: draft.toYearId, toTermId: draft.toTermId!,
        policy: { ...draft.policy, requiresPublishedReport: false }, decisions,
      };
    };

    it("accepts decisions that follow the rules or that the rules left to a person", async () => {
      await expect(rollover.preview(ids.school, await plan())).resolves.toMatchObject({ studentCount: 4 });
    });

    it("requires a reason to override a recommendation", async () => {
      const deviating = await plan((decisions) => {
        const row = decisions.find((item) => item.studentId === pupils.weak)!;
        row.action = "PROMOTED";
        row.toClassId = ids.p6;
      });
      await expect(rollover.preview(ids.school, deviating)).rejects.toThrow(/override reason is required/);
      const justified = await plan((decisions) => {
        const row = decisions.find((item) => item.studentId === pupils.weak)!;
        Object.assign(row, { action: "PROMOTED", toClassId: ids.p6, overrideReason: "Parents appealed; head approved a trial promotion." });
      });
      await expect(rollover.preview(ids.school, justified)).resolves.toBeTruthy();
    });

    it("rejects override reasons on a rollover that cites no run", async () => {
      const uncited = await plan();
      delete uncited.policy.ruleRunId;
      uncited.decisions[0]!.overrideReason = "An unnecessary override reason.";
      await expect(rollover.preview(ids.school, uncited)).rejects.toThrow(/cites a promotion-rule run/);
    });

    it("rejects the run once the underlying results change", async () => {
      const valid = await plan();
      await db.assessmentScore.update({ where: { id: scoreIds[0]! }, data: { percentage: 20 } });
      await expect(rollover.preview(ids.school, valid)).rejects.toThrow(/changed since the promotion-rule run/);
    });
  });
});
