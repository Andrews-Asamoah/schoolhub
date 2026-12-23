import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { describe, expect, it } from "vitest";
import { FinanceBreakdownService } from "./finance-breakdown.service.js";

const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = /test/i.test(url.split("/").pop() ?? "");

describe.skipIf(!enabled)("fee category names (PostgreSQL)", () => {
  it("uses the registry name, never a generic Other", async () => {
    const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
    const id = `cat${Date.now().toString(36)}`;
    const rollback = new Error("rollback");
    let names: string[] = [];
    await db.$transaction(async (tx) => {
      // Only the rows the report joins are needed, so skip foreign keys. Everything is rolled back.
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.feeItemRegistry.create({ data: { id, schoolId: id, name: "Tuition" } });
      await tx.feeItem.create({ data: { id, feeStructureId: id, registryItemId: id, name: "Term tuition", amount: 100 } });
      await tx.bill.create({ data: { id, schoolId: id, studentId: id, academicYearId: id, billNumber: id, totalAmount: 100, balanceAmount: 0 } });
      await tx.billItem.create({ data: { id, billId: id, feeItemId: id, description: "Term tuition", amount: 100, totalAmount: 100, balanceAmount: 0 } });
      await tx.payment.create({ data: { id, schoolId: id, studentId: id, paymentNumber: id, amount: 100, paymentMethod: "CASH", paymentDate: new Date(), status: "COMPLETED" } });
      await tx.paymentItem.create({ data: { id, paymentId: id, billItemId: id, amount: 100 } });
      const report = await new FinanceBreakdownService({ client: tx } as never).income(id, {});
      names = report.feesCollected.byCategory.map((line) => line.name);
      throw rollback;
    }).catch((error) => { if (error !== rollback) throw error; });
    await db.$disconnect();
    expect(names).toEqual(["Tuition"]);
  });
});
