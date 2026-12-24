import { createHash } from "node:crypto";
import { FinanceAuditInterceptor, FinanceSelfAudited } from "./finance-audit.interceptor.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { FinanceService } from "./finance.service.js";
import { BadRequestException, Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { FINANCE_PAYROLL_EXPORT_ROLES, FINANCE_READ_ROLES, FINANCE_WRITE_ROLES, FINANCE_APPROVAL_ACTION_ROLES, canExportFinancePayroll } from "./finance.permissions.js";
import { FinanceWriteRateLimitGuard, SuperAdminReasonGuard } from "./finance-safeguards.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import { CurrentSchoolRole } from "../../common/decorators/current-school-role.decorator.js";
import { CurrentUser, type AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import type { School } from "@prisma/client";
import { z } from "zod";

const rowSchema = z.object({
  billNumber: z.string().trim().min(1), paymentDate: z.string(), method: z.string(), reference: z.string().trim().max(100),
  amounts: z.record(z.string(), z.number().positive()),
});
const uploadSchema = z.object({ commit: z.boolean(), rows: z.array(rowSchema).min(1).max(200) });
const METHODS = ["CASH", "BANK_TRANSFER", "CHEQUE", "MOBILE_MONEY", "CARD", "ONLINE", "OTHER"] as const;
const cents = (value: unknown) => Math.round(Number(value) * 100);

@Controller("finance/bulk-payments")
@UseGuards(SchoolTenantGuard, RolesGuard, SuperAdminReasonGuard, FinanceWriteRateLimitGuard)
@Roles(...FINANCE_WRITE_ROLES)
export class BulkPaymentsController {
  constructor(private readonly prisma: PrismaService, private readonly finance: FinanceService) {}

  /** Bills that still owe money, with the balance per fee category. */
  private async owing(schoolId: string, billNumbers?: string[]) {
    const bills = await this.prisma.client.bill.findMany({
      where: { schoolId, balanceAmount: { gt: 0 }, status: { notIn: ["CANCELLED", "WAIVED"] }, student: { deletedAt: null },
        ...(billNumbers ? { billNumber: { in: billNumbers } } : {}) },
      include: {
        feeStructure: { select: { name: true } }, class: { select: { name: true } },
        student: { select: { admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
        items: { where: { balanceAmount: { gt: 0 } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          include: { feeItem: { select: { name: true, registryItem: { select: { name: true } }, customCategory: { select: { name: true } } } } } },
      },
    });
    return bills.map(bill => ({
      billId: bill.id, studentId: bill.studentId, billNumber: bill.billNumber, admissionNumber: bill.student.admissionNumber,
      student: [bill.student.profile?.firstName, bill.student.profile?.otherNames, bill.student.profile?.lastName].filter(Boolean).join(" "),
      className: bill.class?.name ?? "", feeStructure: bill.feeStructure?.name ?? "",
      items: bill.items.map(item => ({ id: item.id, balance: cents(item.balanceAmount),
        category: item.feeItem?.customCategory?.name ?? item.feeItem?.registryItem?.name ?? item.feeItem?.name ?? item.description })),
    }));
  }

  @Get("template")
  async template(@CurrentSchool() school: School) {
    const bills = await this.owing(school.id);
    return bills.sort((a, b) => a.className.localeCompare(b.className) || a.student.localeCompare(b.student)).map(bill => {
      const owed: Record<string, number> = {};
      for (const item of bill.items) owed[item.category] = (owed[item.category] ?? 0) + item.balance / 100;
      return { billNumber: bill.billNumber, admissionNumber: bill.admissionNumber, student: bill.student,
        className: bill.className, feeStructure: bill.feeStructure, owed };
    });
  }

  /** Checks every row first; nothing is saved unless all rows are acceptable and commit is true. */
  @Post()
  @FinanceSelfAudited()
  async upload(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(uploadSchema)) body: z.infer<typeof uploadSchema>) {
    const bills = new Map((await this.owing(school.id, body.rows.map(row => row.billNumber))).map(bill => [bill.billNumber, bill]));
    const keys = body.rows.map(row => "bulk:" + createHash("sha256").update(`${row.billNumber}|${row.reference.toLowerCase()}`).digest("hex"));
    const done = new Set((await this.prisma.client.payment.findMany({
      where: { schoolId: school.id, idempotencyKey: { in: keys } }, select: { idempotencyKey: true } })).map(p => p.idempotencyKey));
    const seen = new Set<string>();
    const today = new Date().toISOString().slice(0, 10);

    const plan = [];
    for (const [index, row] of body.rows.entries()) {
      const key = keys[index]!;
      const bill = bills.get(row.billNumber);
      const method = METHODS.find(value => value === row.method.trim().toUpperCase().replace(/[ -]+/g, "_"));
      const total = Object.values(row.amounts).reduce((sum, value) => sum + cents(value), 0) / 100;
      const allocations: { billItemId: string; amount: number }[] = [];
      let error = "";
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(row.paymentDate) && !Number.isNaN(Date.parse(row.paymentDate))
        && new Date(row.paymentDate).toISOString().startsWith(row.paymentDate);
      if (done.has(key)) error = "Already recorded";
      else if (!row.reference) error = "Enter a receipt or transaction reference";
      else if (seen.has(key)) error = "Same bill and reference appears twice";
      else if (!bill) error = "Bill not found or nothing owing";
      else if (!method) error = "Unknown payment method";
      else if (!validDate || row.paymentDate > today) error = "Invalid or future payment date";
      else if (!total) error = "No amount entered";
      else {
        for (const [category, value] of Object.entries(row.amounts)) {
          let left = cents(value);
          // Balances are reduced as we go, so two rows for one bill cannot overpay it.
          for (const item of bill.items.filter(candidate => candidate.category === category)) {
            const applied = Math.min(left, item.balance);
            if (applied > 0) { allocations.push({ billItemId: item.id, amount: applied / 100 }); item.balance -= applied; left -= applied; }
          }
          if (left > 0) error = `${category}: more than is owed`;
        }
        if (!error && await this.prisma.client.payment.findFirst({
          where: { schoolId: school.id, studentId: bill.studentId, referenceNumber: row.reference, status: "COMPLETED" }, select: { id: true } })) {
          error = "This student already has a payment with that reference";
        }
      }
      seen.add(key);
      plan.push({ row: index + 1, billNumber: row.billNumber, student: bill?.student ?? "", total, error,
        payment: !error && bill && method ? { studentId: bill.studentId, billId: bill.billId, amount: total, paymentMethod: method,
          paymentDate: row.paymentDate, referenceNumber: row.reference, idempotencyKey: key, allocations } : null });
    }

    const valid = plan.every(line => !line.error);
    const results = [];
    for (const { payment, ...line } of plan) {
      let saved = false;
      if (body.commit && valid && payment) {
        try { await this.finance.recordPayment(school.id, user.id, payment); saved = true; }
        catch (failure) { line.error = failure instanceof Error ? failure.message : "Could not record this payment"; }
      }
      results.push({ ...line, saved });
    }
    return { valid, results };
  }
}
