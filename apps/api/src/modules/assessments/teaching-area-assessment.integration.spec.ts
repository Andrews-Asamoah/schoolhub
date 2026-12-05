import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { saveAssessmentTemplateSchema } from "@schoolhub/shared";
import type { AssessmentEntryService } from "./assessment-entry.service.js";
import type { AssessmentSetupService } from "./assessment-setup.service.js";

const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => { try { return /test/i.test(new URL(url).pathname); } catch { return false; } })();

/**
 * One assessment ("End of Term Examination", all subjects) must work for a subject that is taught in
 * teaching areas without anyone configuring components per area. Each area's marks are their own cells.
 */
describe.skipIf(!enabled)("one assessment for subjects with teaching areas (PostgreSQL)", { timeout: 90_000 }, () => {
  let db: PrismaClient, setup: AssessmentSetupService, entry: AssessmentEntryService;
  const tag = "ta" + Date.now().toString(36);
  const actor = tag + "-actor";
  let schoolId = "", classId = "", termId = "", gradingSystemId = "", studentId = "";
  let ict = "", maths = "", areaA = "", areaB = "", templateId = "", testId = "", examId = "";

  const components = [
    { name: "Class test", componentType: "CLASS_TEST", maxMarks: 30, weight: 30 },
    { name: "Exam", componentType: "FINAL_EXAM", maxMarks: 100, weight: 70 },
  ];
  const template = (over: Record<string, unknown> = {}) => saveAssessmentTemplateSchema.parse({
    name: "End of Term Examination", gradingSystemId, classIds: [classId], isActive: true, isLocked: false, components, ...over,
  });
  const save = (subjectId: string, subjectStrandId: string | undefined, marks: [number, number]) => entry.saveEntries(schoolId, actor, "admin", {
    classId, subjectId, templateId, subjectStrandId,
    entries: [
      { studentId, componentId: testId, occurrenceIndex: 0, marks: marks[0] },
      { studentId, componentId: examId, occurrenceIndex: 0, marks: marks[1] },
    ],
  });
  const sheet = (subjectId: string, subjectStrandId?: string) => entry.getSheet(schoolId, actor, "admin", { classId, subjectId, templateId, subjectStrandId });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BETTER_AUTH_SECRET ??= "integration-test-secret-0123456789abcdef";
    process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
    process.env.WEB_ORIGIN ??= "http://localhost:5173";
    db = (await import("../../prisma/prisma.client.js")).prisma;
    const { AssessmentSetupService } = await import("./assessment-setup.service.js");
    const { AssessmentEntryService } = await import("./assessment-entry.service.js");
    setup = new AssessmentSetupService({ client: db } as never);
    entry = new AssessmentEntryService({ client: db } as never, {} as never);

    await db.organization.create({ data: { id: tag + "o", name: "Synthetic", slug: tag + "o" } });
    schoolId = (await db.school.create({ data: { organizationId: tag + "o", name: "Area School", code: (tag + "A").toUpperCase(), subdomain: tag + "a" } })).id;
    await db.user.create({ data: { id: actor, name: actor, email: actor + "@example.test" } });
    const year = await db.academicYear.create({ data: { schoolId, name: "2026/27", startDate: new Date("2026-09-01"), endDate: new Date("2027-07-31"), isCurrent: true } });
    termId = (await db.term.create({ data: { academicYearId: year.id, name: "Term 1", termNumber: 1, startDate: new Date("2026-09-01"), endDate: new Date("2026-12-18"), isCurrent: true } })).id;
    classId = (await db.class.create({ data: { schoolId, academicYearId: year.id, name: "JHS 1", level: "JHS1" } })).id;
    ict = (await db.subject.create({ data: { schoolId, name: "ICT", code: "ICT" } })).id;
    maths = (await db.subject.create({ data: { schoolId, name: "Mathematics", code: "MTH" } })).id;
    areaA = (await db.subjectStrand.create({ data: { subjectId: ict, name: "Computing", code: "COMP", contributionPercent: 50, sortOrder: 1 } })).id;
    areaB = (await db.subjectStrand.create({ data: { subjectId: ict, name: "Digital literacy", code: "DIGI", contributionPercent: 50, sortOrder: 2 } })).id;
    await db.classSubject.createMany({ data: [{ classId, subjectId: ict }, { classId, subjectId: maths }] });
    gradingSystemId = (await db.gradingSystem.create({ data: { schoolId, name: "Std", code: tag + "S", method: "SCORE_BANDS" } })).id;
    await db.gradeScale.createMany({ data: [
      { gradingSystemId, grade: "A", description: "Excellent", minScore: 70, maxScore: 100, gradePoint: 4, displayOrder: 1 },
      { gradingSystemId, grade: "F", description: "Fail", minScore: 0, maxScore: 69.99, gradePoint: 0, displayOrder: 2 },
    ] });
    const user = await db.user.create({ data: { id: tag + "p", name: "Pupil", email: tag + "p@example.test" } });
    const profile = await db.userProfile.create({ data: { userId: user.id, firstName: "Ama", lastName: "Pupil" } });
    studentId = (await db.student.create({ data: { schoolId, studentId: tag + "s", profileId: profile.id, classId } })).id;
    await db.enrollment.create({ data: { studentId, classId, academicYearId: year.id, termId, status: "ACTIVE" } });

    // The point of the feature: no teaching area is mentioned anywhere in the setup.
    templateId = (await setup.createTemplate(schoolId, actor, template())).id;
    const rows = await db.assessmentComponent.findMany({ where: { templateId } });
    testId = rows.find((row) => row.name === "Class test")!.id;
    examId = rows.find((row) => row.name === "Exam")!.id;
  });

  afterAll(async () => {
    await db.assessmentScore.deleteMany({ where: { template: { schoolId } } });
    await db.assessmentTemplate.deleteMany({ where: { schoolId } });
    await db.$disconnect();
  });

  it("offers the all-subjects assessment to a subject with teaching areas, for each area", async () => {
    const result = await sheet(ict, areaA);
    expect(result.template?.name).toBe("End of Term Examination");
    expect(result.areaOptions.map((area) => area.id).sort()).toEqual([areaA, areaB].sort());
    expect(result.template?.components.map((component) => component.name)).toEqual(["Class test", "Exam"]);
    expect(result.readOnlyReason).toBeNull();
  });

  it("keeps each area's marks apart even though they share the same components", async () => {
    await save(ict, areaA, [30, 50]); // 100% of 30% + 50% of 70% = 65
    const a = await sheet(ict, areaA);
    expect(a.students[0]!.percentage).toBe(65);
    expect(a.students[0]!.complete).toBe(true);
    // The other area has nothing yet, and the subject has no grade until every area is in.
    const b = await sheet(ict, areaB);
    expect(b.students[0]!.marks).toEqual([]);
    expect(a.students[0]!.grade).toBeNull();

    await save(ict, areaB, [15, 100]); // 50% of 30% + 100% of 70% = 85
    const after = await sheet(ict, areaA);
    expect(after.students[0]!.marks.map((cell) => cell.marks).sort((x, y) => x - y)).toEqual([30, 50]);
    expect(after.students[0]!.aggregatePercentage).toBe(75); // 50% x 65 + 50% x 85
    expect(after.students[0]!.grade).toBe("A");

    const cells = await db.componentScore.findMany({ where: { assessmentScore: { studentId, subjectId: ict } }, orderBy: [{ scopeKey: "asc" }, { componentId: "asc" }] });
    expect(cells).toHaveLength(4);
    expect(new Set(cells.map((cell) => cell.scopeKey))).toEqual(new Set([areaA, areaB]));
    const stored = await db.assessmentScore.findFirstOrThrow({ where: { studentId, subjectId: ict, termId, templateId } });
    expect(Number(stored.percentage)).toBe(75);
    expect(stored.grade).toBe("A");
  });

  it("signs the subject off only once every area has submitted", async () => {
    await entry.submit(schoolId, actor, "admin", { classId, subjectId: ict, templateId, subjectStrandId: areaA, excusedStudentIds: [] });
    expect((await db.assessmentScore.findFirstOrThrow({ where: { studentId, subjectId: ict, templateId } })).status).toBe("DRAFT");
    await entry.submit(schoolId, actor, "admin", { classId, subjectId: ict, templateId, subjectStrandId: areaB, excusedStudentIds: [] });
    expect((await db.assessmentScore.findFirstOrThrow({ where: { studentId, subjectId: ict, templateId } })).status).toBe("SUBMITTED");
  });

  it("still marks a subject without teaching areas as a whole", async () => {
    await save(maths, undefined, [24, 80]); // 80% of 30 + 80% of 70 = 80
    const result = await sheet(maths);
    expect(result.students[0]!.percentage).toBe(80);
    const cells = await db.componentScore.findMany({ where: { assessmentScore: { studentId, subjectId: maths } } });
    expect(cells.every((cell) => cell.scopeKey === "ALL")).toBe(true);
  });

  it("refuses to enter a subject with areas without choosing one", async () => {
    await expect(save(ict, undefined, [1, 1])).rejects.toThrow(/teaching area/i);
  });

  it("reports the area split on the subject's result", async () => {
    const { learningAreaBreakdown } = await import("./report-card-data.js");
    const cells = await db.componentScore.findMany({ where: { assessmentScore: { studentId, subjectId: ict } } });
    const split = learningAreaBreakdown(
      components.map((component, index) => ({ id: index ? examId : testId, componentType: component.componentType, maxMarks: component.maxMarks, weight: component.weight })),
      cells.map((cell) => ({ componentId: cell.componentId, marksObtained: Number(cell.marksObtained), scopeKey: cell.scopeKey })),
      [{ id: areaA, name: "Computing", weight: 50 }, { id: areaB, name: "Digital literacy", weight: 50 }],
    );
    expect(split.map((area) => [area.name, area.score])).toEqual([["Computing", 65], ["Digital literacy", 85]]);
  });

  it("still accepts and scores an assessment that pins components to each area", async () => {
    const pinned = (id: string) => components.map((component) => ({ ...component, name: `${component.name} ${id === areaA ? "A" : "B"}`, subjectStrandId: id }));
    const legacy = await setup.createTemplate(schoolId, actor, template({ name: "Pinned", subjectCode: "ICT", components: [...pinned(areaA), ...pinned(areaB)] }));
    const rows = await db.assessmentComponent.findMany({ where: { templateId: legacy.id, subjectStrandId: areaB } });
    const test = rows.find((row) => row.name.startsWith("Class"))!.id;
    const exam = rows.find((row) => row.name.startsWith("Exam"))!.id;
    await entry.saveEntries(schoolId, actor, "admin", { classId, subjectId: ict, templateId: legacy.id, subjectStrandId: areaB, entries: [
      { studentId, componentId: test, occurrenceIndex: 0, marks: 30 }, { studentId, componentId: exam, occurrenceIndex: 0, marks: 100 },
    ] });
    const result = await entry.getSheet(schoolId, actor, "admin", { classId, subjectId: ict, templateId: legacy.id, subjectStrandId: areaB });
    expect(result.students[0]!.percentage).toBe(100);
    expect(result.template?.components.map((component) => component.subjectStrandId)).toEqual([areaB, areaB]);
  });

  describe("setup validation", () => {
    it("accepts a subject-specific assessment that names no teaching area", async () => {
      await expect(setup.createTemplate(schoolId, actor, template({ name: "ICT exam", subjectCode: "ICT" }))).resolves.toBeTruthy();
    });

    it("rejects a teaching area on an assessment that covers every subject", async () => {
      await expect(setup.createTemplate(schoolId, actor, template({ name: "Bad", components: components.map((component) => ({ ...component, subjectStrandId: areaA })) })))
        .rejects.toThrow(/subject-specific/i);
    });

    it("rejects a teaching area that belongs to another subject", async () => {
      const foreign = (await db.subjectStrand.create({ data: { subjectId: maths, name: "Algebra", contributionPercent: 100 } })).id;
      await expect(setup.createTemplate(schoolId, actor, template({ name: "Wrong", subjectCode: "ICT", components: [{ ...components[0]!, weight: 100, subjectStrandId: foreign }] })))
        .rejects.toThrow(/belonging to the selected subject/i);
    });

    it("checks that every area adds up to 100% when some components are pinned", async () => {
      // 30% shared + 70% pinned to one area only leaves the other area at 30%.
      await expect(setup.createTemplate(schoolId, actor, template({ name: "Lopsided", subjectCode: "ICT", components: [
        { ...components[0]! }, { ...components[1]!, subjectStrandId: areaA },
      ] }))).rejects.toThrow(/add up to 100%/i);
    });
  });

  it("no longer reports a subject with teaching areas as uncovered", async () => {
    const result = await setup.getSetup(schoolId);
    expect(result.uncovered.filter((pair) => pair.classId === classId)).toEqual([]);
  });

  it("backfills marks on pinned components to their own area in the migration", async () => {
    // The migration's own statement, run on a mark written the old way (default scope, pinned component).
    const legacy = await db.assessmentTemplate.findFirstOrThrow({ where: { schoolId, name: "Pinned" }, include: { components: true } });
    const pin = legacy.components.find((component) => component.subjectStrandId === areaA)!;
    const score = await db.assessmentScore.findFirstOrThrow({ where: { studentId, subjectId: ict, termId, templateId: legacy.id } });
    await db.componentScore.create({ data: { assessmentScoreId: score.id, componentId: pin.id, marksObtained: 10, maxMarks: 30, percentage: 33, weightedScore: 10 } });
    await db.$executeRaw`UPDATE "component_scores" AS cs SET "scopeKey" = ac."subjectStrandId" FROM "assessment_components" AS ac WHERE ac."id" = cs."componentId" AND ac."subjectStrandId" IS NOT NULL`;
    const row = await db.componentScore.findFirstOrThrow({ where: { assessmentScoreId: score.id, componentId: pin.id } });
    expect(row.scopeKey).toBe(areaA);
  });
});
