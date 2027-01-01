import "reflect-metadata";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../../env.js", () => ({ env: { NODE_ENV: "test" } }));
import { AssessmentsService } from "./assessments.service.js";

const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => { try { return /test/i.test(new URL(url).pathname); } catch { return false; } })();

describe.skipIf(!enabled)("a pupil's own report", { timeout: 60000 }, () => {
  let db: PrismaClient, schoolId = "", termId = "", studentId = "", setId = "", scoreId = "";
  const tag = "ownreport" + Date.now().toString(36);
  const pupil = tag + "pupil", tutor = tag + "tutor";
  const service = () => new AssessmentsService({ client: db } as never);
  const mine = () => service().getMyReportCard(schoolId, pupil);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = (await import("../../prisma/prisma.client.js")).prisma;
    await db.organization.create({ data: { id: tag, name: tag, slug: tag } });
    schoolId = (await db.school.create({ data: { organizationId: tag, name: tag, code: tag, subdomain: tag } })).id;
    const dates = { startDate: new Date("2026-09-01"), endDate: new Date("2026-12-20") };
    const yearId = (await db.academicYear.create({ data: { schoolId, name: tag, isCurrent: true, ...dates } })).id;
    termId = (await db.term.create({ data: { academicYearId: yearId, name: "Term 1", termNumber: 1, isCurrent: true, ...dates } })).id;
    const classId = (await db.class.create({ data: { schoolId, name: "JHS 1", level: "JHS 1" } })).id;
    const profiles: Record<string, string> = {};
    for (const id of [pupil, tutor]) {
      await db.user.create({ data: { id, name: id, email: id + "@example.test" } });
      profiles[id] = (await db.userProfile.create({ data: { userId: id, firstName: id, lastName: "Test", phone: "0240000000" } })).id;
    }
    studentId = (await db.student.create({ data: { schoolId, studentId: pupil, profileId: profiles[pupil]!, classId } })).id;
    await db.enrollment.create({ data: { studentId, classId, academicYearId: yearId, termId } });
    const departmentId = (await db.department.create({ data: { schoolId, name: tag, code: tag } })).id;
    const teacherId = (await db.teacher.create({ data: { schoolId, teacherId: tutor, profileId: profiles[tutor]!, departmentId, monthlySalary: 5000 } })).id;
    const subjectId = (await db.subject.create({ data: { schoolId, name: "Maths", code: tag } })).id;
    const gradingSystemId = (await db.gradingSystem.create({ data: { schoolId, name: tag, code: tag } })).id;
    const templateId = (await db.assessmentTemplate.create({ data: { schoolId, gradingSystemId, name: "End of term", category: "TERMLY" } })).id;
    scoreId = (await db.assessmentScore.create({ data: { studentId, subjectId, termId, templateId, totalScore: 40, percentage: 40, status: "DRAFT" } })).id;
    await db.remark.create({ data: { studentId, teacherId, termId, remarkType: "ACADEMIC", content: "Private until published" } });
    const cardTemplate = await db.reportCardTemplate.create({ data: { schoolId, name: tag, layout: {} } });
    setId = (await db.reportCardSet.create({ data: { schoolId, templateId: cardTemplate.id, assessmentTemplateId: templateId, academicYearId: yearId, termId, name: tag } })).id;
    await db.reportCard.create({ data: { setId, studentId, data: {} } });
  });

  afterAll(async () => {
    if (!db) return;
    await db.remark.deleteMany({ where: { studentId } });
    await db.school.deleteMany({ where: { id: schoolId } });
    await db.organization.deleteMany({ where: { id: tag } });
    await db.userProfile.deleteMany({ where: { userId: { in: [pupil, tutor] } } });
    await db.user.deleteMany({ where: { id: { in: [pupil, tutor] } } });
  });

  const publish = async () => {
    await db.reportCardSet.update({ where: { id: setId }, data: { status: "PUBLISHED", publishedAt: new Date() } });
    await db.reportCard.updateMany({ where: { setId }, data: { publishedAt: new Date() } });
  };

  it("shows no marks or remarks before the report is published", async () => {
    const report = await mine();
    expect(report.scores).toEqual([]);
    expect(report.remarks).toEqual([]);
  });

  it("still withholds a draft mark after publication", async () => {
    await publish();
    expect((await mine()).scores).toEqual([]);
  });

  it("shows signed-off marks once published, and only the teacher's name", async () => {
    await db.assessmentScore.update({ where: { id: scoreId }, data: { status: "SUBMITTED" } });
    const report = await mine();
    expect(report.scores).toHaveLength(1);
    expect(report.remarks[0]!.teacher).toEqual({ profile: { firstName: tutor, otherNames: null, lastName: "Test" } });
    expect(JSON.stringify(report.remarks)).not.toMatch(/monthlySalary|0240000000/);
  });
});
