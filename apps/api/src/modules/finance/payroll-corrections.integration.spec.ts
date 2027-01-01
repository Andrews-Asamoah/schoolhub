import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { FinanceService } from "./finance.service.js";

vi.mock("../../env.js", () => ({ env: {} }));
const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => { try { return /test/i.test(new URL(url).pathname); } catch { return false; } })();

describe.skipIf(!enabled)("payroll duplicate pay and correction on PostgreSQL", { timeout: 60_000 }, () => {
  let db: PrismaClient;
  let service: FinanceService;
  let schoolId = "";
  let staffId = "";
  const key = "fix-" + randomUUID();
  const maker = key + "-maker";
  const checker = key + "-checker";
  const person = key + "-person";
  const accountant = { id: maker, role: "accountant" };
  const owner = { id: checker, role: "owner" };
  const period = { month: 7, year: 2026, confirmResidentTaxTreatment: true as const };
  const reason = "Wrong salary used for July";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = (await import("../../prisma/prisma.client.js")).prisma;
    const { FinanceService: Finance } = await import("./finance.service.js");
    const { FinancePostingService } = await import("./finance-posting.service.js");
    const { FinanceApprovalService } = await import("./finance-approval.service.js");
    const prisma = { client: db } as never;
    service = new Finance(prisma, new FinancePostingService(), new FinanceApprovalService(prisma));
    await db.user.createMany({ data: [maker, checker, person].map(id => ({ id, name: id, email: id + "@test.invalid" })) });
    await db.organization.create({ data: { id: key, slug: key, name: key } });
    schoolId = (await db.school.create({ data: { organizationId: key, code: key, subdomain: key, name: key } })).id;
    const department = await db.department.create({ data: { schoolId, code: "A", name: "Academics" } });
    const profile = await db.userProfile.create({ data: { userId: person, firstName: "Ama", lastName: "Both" } });
    await db.teacher.create({ data: { schoolId, departmentId: department.id, teacherId: "T1", profileId: profile.id, firstName: "Ama", lastName: "Both", monthlySalary: 2000 } });
    staffId = (await db.staff.create({ data: { school: { connect: { id: schoolId } }, staffId: "S1", staffType: "LIBRARIAN", monthlySalary: 1500, profile: { connect: { id: profile.id } } } })).id;
    const setting = { schoolId, status: "ACTIVE" as const, approvedById: checker, effectiveFrom: new Date("2026-01-01"), sourceNote: "Synthetic rates" };
    await db.payrollTaxSchedule.create({ data: { ...setting, name: "P", nonResidentRate: 25, bands: { create: { position: 0, rate: 10 } } } });
    await db.payrollContributionScheme.create({ data: { ...setting, key: "SSNIT_TIER1", label: "SSNIT", base: "BASIC", employeeRate: 5.5, employerRate: 13 } });
  });

  it("refuses to pay one person from both records", async () => {
    await expect(service.generatePayrollDraft(schoolId, maker, period)).rejects.toThrow(/Ama Both would be paid twice/);
    expect(await db.payrollRecord.count({ where: { schoolId } })).toBe(0);
    await db.staff.update({ where: { id: staffId }, data: { monthlySalary: 0 } });
    expect((await service.generatePayrollDraft(schoolId, maker, period)).includedCount).toBe(1);
  });

  it("lets a second person cancel an approved run with a reason, then regenerate it", async () => {
    const run = await db.payrollRecord.findFirstOrThrow({ where: { schoolId } });
    await service.transitionPayroll(schoolId, run.id, { status: "APPROVED" }, owner);
    const cancel = (actor: { id: string; role: string }, why?: string) =>
      service.transitionPayroll(schoolId, run.id, { status: "CANCELLED", reason: why }, actor);
    await expect(cancel(owner)).rejects.toThrow(/Say why/);
    await expect(cancel(accountant, reason)).rejects.toThrow(/other than the person who prepared/);
    await expect(cancel({ id: checker, role: "admin" }, reason)).rejects.toThrow(/Only the owner/);
    await expect(cancel(owner, reason)).resolves.toMatchObject({ status: "CANCELLED" });
    const audit = await db.auditLog.findMany({ where: { schoolId, entityId: run.id } });
    expect(JSON.stringify(audit)).toContain(reason);
    expect((await service.generatePayrollDraft(schoolId, maker, period)).payrollRecord.runNumber).toBe(2);
  });

  it("puts the statutory SSNIT minimum in the Ghana starter schemes", async () => {
    const { ghanaSchemeTemplates } = await import("./payroll-settings.templates.js");
    expect(ghanaSchemeTemplates("2026-01-01").map(scheme => scheme.insurableMin)).toEqual(["587.80", "587.80"]);
  });
});
