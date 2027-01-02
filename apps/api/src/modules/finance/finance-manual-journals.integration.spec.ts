import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { FinanceManualJournalsService as ServiceType } from "./finance-manual-journals.service.js";

const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => { try { return /test/i.test(new URL(url).pathname); } catch { return false; } })();
const today = () => new Date().toISOString().slice(0, 10);
const D = (value: string) => new Prisma.Decimal(value);

describe.skipIf(!enabled)("P2 manual journal lifecycle (PostgreSQL)", { timeout: 90_000 }, () => {
  let db: PrismaClient;
  let service: ServiceType;
  const run = "mjn-" + Date.now().toString(36);
  let schoolId = "";
  let cashId = "";
  let revenueId = "";
  let payableId = "";
  let originalId = "";
  let reverseId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { prisma } = await import("../../prisma/prisma.client.js");
    const { FinanceManualJournalsService } = await import("./finance-manual-journals.service.js");
    const { FinancePostingService } = await import("./finance-posting.service.js");
    db = prisma;
    service = new FinanceManualJournalsService(
      { client: db } as never,
      new FinancePostingService(),
    );
    await db.organization.create({ data: { id: run + "-org", name: run, slug: run } });
    schoolId = (await db.school.create({
      data: { organizationId: run + "-org", name: run, subdomain: run, code: run.toUpperCase() },
    })).id;
    await db.financeApprovalSetting.createMany({ data: ["PAYROLL_SETTINGS","BANK_RECONCILIATION","PERIOD_CONTROL","MANUAL_JOURNAL","INVOICE_ADJUSTMENT","ACCOUNT_MAPPING"].map(control => ({ schoolId, control: control as never, required: true, approverRoles: ["owner","headteacher"] })) });
    cashId = (await db.chartAccount.create({
      data: { schoolId, code: "1000", name: "Cash", accountType: "ASSET", category: "CASH" },
    })).id;
    revenueId = (await db.chartAccount.create({
      data: { schoolId, code: "4000", name: "Tuition", accountType: "REVENUE", category: "SCHOOL_FEES" },
    })).id;
    payableId = (await db.chartAccount.create({
      data: { schoolId, code: "2000", name: "Payable", accountType: "LIABILITY", category: "ACCOUNTS_PAYABLE" },
    })).id;
  });

  afterAll(async () => {
    if (!db || !schoolId) return;
    try {
      await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('app.finance_archive_purge', 'on', true)`;
        await tx.financeManualJournalPosting.deleteMany({ where: { journal: { schoolId } } });
        const journals = await tx.financeManualJournal.findMany({ where: { schoolId }, select: { id: true } });
        await tx.financeManualJournalLine.deleteMany({ where: { journalId: { in: journals.map(x => x.id) } } });
        await tx.financeManualJournal.deleteMany({ where: { schoolId, reversalOfId: { not: null } } });
        await tx.financeManualJournal.deleteMany({ where: { schoolId } });
        await tx.financeApprovalRequest.deleteMany({ where: { schoolId } });
        await tx.financeApprovalPolicy.deleteMany({ where: { schoolId } });
        const entries = await tx.financeJournalEntry.findMany({ where: { schoolId }, select: { id: true } });
        await tx.financeJournalLine.deleteMany({ where: { entryId: { in: entries.map(x => x.id) } } });
        await tx.financeJournalEntry.deleteMany({ where: { schoolId } });
        await tx.transaction.deleteMany({ where: { schoolId } });
        await tx.chartAccount.deleteMany({ where: { schoolId } });
        await tx.school.deleteMany({ where: { id: schoolId } });
        await tx.organization.deleteMany({ where: { id: run + "-org" } });
      });
    } finally {
      await db.$disconnect();
    }
  });

  it("rejects cross-school accounts and prevents duplicate idempotency keys", async () => {
    const draft = await service.create(schoolId, "accountant", {
      postingDate: today(), description: "Owner-approved manual fee adjustment",
      idempotencyKey: run + "-original",
      lines: [
        { accountId: cashId, side: "DEBIT", amount: "100.00" },
        { accountId: revenueId, side: "CREDIT", amount: "60.00" },
        { accountId: payableId, side: "CREDIT", amount: "40.00" },
      ],
    });
    originalId = draft.id;
    await expect(service.create(schoolId, "accountant", {
      postingDate: today(), description: "Owner-approved manual fee adjustment",
      idempotencyKey: run + "-original",
      lines: [{ accountId: cashId, side: "DEBIT", amount: "1.00" },
        { accountId: revenueId, side: "CREDIT", amount: "1.00" }],
    })).rejects.toThrow(/idempotency key/i);
    await expect(service.create(schoolId, "accountant", {
      postingDate: today(), description: "Cross-school journal disallowed",
      idempotencyKey: run + "-foreign",
      lines: [{ accountId: cashId, side: "DEBIT", amount: "1.00" },
        { accountId: "not-a-valid-school-account", side: "CREDIT", amount: "1.00" }],
    })).rejects.toThrow(/belong to this school/i);
  });

  it("requires independent maker-checker approval and freezes the submitted lines", async () => {
    await service.submit(schoolId, "accountant", originalId);
    await expect(service.decide(schoolId, "accountant", originalId,
      "accountant", false, "APPROVED", "I verified the journal")).rejects.toThrow(/approver chosen by the school/i);
    await expect(service.decide(schoolId, "accountant", originalId,
      "owner", false, "APPROVED", "I verified the journal")).rejects.toThrow(/preparer may never approve/i);
    const line = (await service.get(schoolId, originalId)).lines[0]!;
    await expect(db.financeManualJournalLine.update({
      where: { id: line.id }, data: { amount: D("20.00") },
    })).rejects.toThrow(/cannot be changed/i);
    await service.decide(schoolId, "owner", originalId, "owner", false,
      "APPROVED", "Approved after independent review");
    await expect(service.post(schoolId, "owner", originalId)).rejects.toThrow(/approver cannot/i);
  });

  it("posts two immutable pairs atomically and remains idempotent", async () => {
    const result = await service.post(schoolId, "accountant", originalId);
    expect(result).toMatchObject({ status: "POSTED", postingCount: 2 });
    expect(await service.post(schoolId, "accountant", originalId)).toMatchObject({ alreadyPosted: true });
    const posted = await db.financeManualJournalPosting.findMany({ where: { journalId: originalId } });
    expect(posted).toHaveLength(2);
    expect((await db.chartAccount.findUniqueOrThrow({ where: { id: cashId } })).balance.toFixed(2)).toBe("100.00");
    expect((await db.chartAccount.findUniqueOrThrow({ where: { id: revenueId } })).balance.toFixed(2)).toBe("60.00");
    expect((await db.chartAccount.findUniqueOrThrow({ where: { id: payableId } })).balance.toFixed(2)).toBe("40.00");
    const { FinanceLedgerIntegrityService } = await import("./finance-ledger-integrity.service.js");
    const report = await new FinanceLedgerIntegrityService({ client: db } as never).check(schoolId);
    expect([report.I1.status, report.I2.status, report.I3.status]).toEqual(["PASS", "PASS", "PASS"]);
  });

  it("reverses with a fresh, independently approved posting and does not rewrite history", async () => {
    const reversal = await service.requestReversal(schoolId, "accountant", originalId, {
      postingDate: today(), reason: "Correcting an approved but erroneous journal",
      idempotencyKey: run + "-reversal",
    });
    reverseId = reversal.id;
    await expect(service.requestReversal(schoolId, "accountant", originalId, {
      postingDate: today(), reason: "A second reversal is forbidden", idempotencyKey: run + "-another",
    })).rejects.toThrow(/already exists/i);
    await service.submit(schoolId, "accountant", reverseId);
    await service.decide(schoolId, "owner", reverseId, "headteacher", false, "APPROVED", "Approved correction");
    expect((await service.post(schoolId, "accountant", reverseId)).status).toBe("POSTED");
    expect((await service.get(schoolId, originalId)).status).toBe("REVERSED");
    expect((await db.chartAccount.findUniqueOrThrow({ where: { id: cashId } })).balance.toFixed(2)).toBe("0.00");
    expect((await db.chartAccount.findUniqueOrThrow({ where: { id: revenueId } })).balance.toFixed(2)).toBe("0.00");
    expect((await db.chartAccount.findUniqueOrThrow({ where: { id: payableId } })).balance.toFixed(2)).toBe("0.00");
    expect(await db.transaction.count({ where: { schoolId } })).toBe(4);
  });

  it("completes the approval step on submit when the school does not require a second approver", async () => {
    const { POLICY_WAIVER_NOTE } = await import("./finance-approval-settings.js");
    const where = { schoolId_control: { schoolId, control: "MANUAL_JOURNAL" as const } };
    await db.financeApprovalSetting.update({ where, data: { required: false, approverRoles: [] } });
    const lines = [
      { accountId: cashId, side: "DEBIT" as const, amount: "10.00" },
      { accountId: revenueId, side: "CREDIT" as const, amount: "10.00" },
    ];
    const waived = await service.create(schoolId, "accountant", {
      postingDate: today(), description: "Journal completed without a second approver",
      idempotencyKey: run + "-waived", lines,
    });
    const submitted = await service.submit(schoolId, "accountant", waived.id);
    expect(submitted.status).toBe("APPROVED");
    const approval = await db.financeApprovalRequest.findUniqueOrThrow({ where: { id: submitted.approvalRequestId } });
    expect(approval).toMatchObject({
      status: "APPROVED", waivedByPolicy: true, requestedById: "accountant", decidedById: "accountant",
    });
    expect(approval.decisionNote).toBe(POLICY_WAIVER_NOTE);
    expect((await service.post(schoolId, "accountant", waived.id)).status).toBe("POSTED");

    // Switching approval back on applies to the next submission.
    await db.financeApprovalSetting.update({ where, data: { required: true, approverRoles: ["owner"] } });
    const strict = await service.create(schoolId, "accountant", {
      postingDate: today(), description: "Journal submitted while a second approver is required",
      idempotencyKey: run + "-strict-again", lines,
    });
    expect((await service.submit(schoolId, "accountant", strict.id)).status).toBe("PENDING_APPROVAL");
    // The headteacher is not a chosen approver now.
    await expect(service.decide(schoolId, "head", strict.id, "headteacher", false, "APPROVED", "Trying to approve this"))
      .rejects.toThrow(/approver chosen by the school/i);

    // An item still pending when approval is later switched off is not stranded: owner or
    // headteacher can decide it, but the preparer still cannot approve their own entry.
    await db.financeApprovalSetting.update({ where, data: { required: false, approverRoles: [] } });
    await expect(service.decide(schoolId, "accountant", strict.id, "accountant", false, "APPROVED", "I verified the journal"))
      .rejects.toThrow(/approver chosen by the school/i);
    await service.decide(schoolId, "owner", strict.id, "owner", false, "APPROVED", "Approved after the policy changed");

    const { FinanceLedgerIntegrityService } = await import("./finance-ledger-integrity.service.js");
    const report = await new FinanceLedgerIntegrityService({ client: db } as never).check(schoolId);
    expect([report.I1.status, report.I2.status, report.I3.status]).toEqual(["PASS", "PASS", "PASS"]);
  });

  it("allows a new reversal after one is rejected, keeping the rejected one on record", async () => {
    await db.financeApprovalSetting.update({
      where: { schoolId_control: { schoolId, control: "MANUAL_JOURNAL" } }, data: { required: true, approverRoles: ["owner"] },
    });
    // The audit log needs a real user.
    const preparer = run + "-preparer";
    await db.user.create({ data: { id: preparer, name: preparer, email: preparer + "@example.test" } });
    const journal = await service.create(schoolId, "accountant", {
      postingDate: today(), description: "Journal whose first reversal is rejected", idempotencyKey: run + "-retry-original",
      lines: [{ accountId: cashId, side: "DEBIT", amount: "5.00" }, { accountId: revenueId, side: "CREDIT", amount: "5.00" }],
    });
    await service.submit(schoolId, "accountant", journal.id);
    await service.decide(schoolId, "owner", journal.id, "owner", false, "APPROVED", "Approved after review");
    await service.post(schoolId, "accountant", journal.id);
    const ask = (key: string) => service.requestReversal(schoolId, preparer, journal.id, {
      postingDate: today(), reason: "Posted against the wrong account", idempotencyKey: run + key,
    });
    const first = await ask("-retry-first");
    await service.submit(schoolId, preparer, first.id);
    await service.decide(schoolId, "owner", first.id, "owner", false, "REJECTED", "Wrong date on this one");
    const second = await ask("-retry-second");
    expect(second.reversalOfId).toBe(journal.id);
    expect(await service.get(schoolId, first.id)).toMatchObject({ status: "REJECTED", reversalOfId: null });
    await expect(ask("-retry-third")).rejects.toThrow(/already exists/);
    expect(await db.auditLog.count({ where: { entityId: first.id, userId: preparer } })).toBe(1);
    await db.user.delete({ where: { id: preparer } });
  });
});
