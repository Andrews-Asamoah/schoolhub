import { describe, expect, it, vi } from "vitest";
import { FinanceBreakdownService } from "./finance-breakdown.service.js";

describe("expenditure breakdown", () => {
  it("includes manual journals net of their reversals", async () => {
    const expense = { name: "Utilities", accountType: "EXPENSE" };
    const cash = { name: "Cash", accountType: "ASSET" };
    const client = {
      expense: { findMany: vi.fn().mockResolvedValue([]) },
      payslip: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([
        { amount: 100, debitAccount: expense, creditAccount: cash },
        { amount: 30, debitAccount: cash, creditAccount: expense },
      ]) },
    };
    const result = await new FinanceBreakdownService({ client } as never).expenditure("school", {});
    expect(result.total).toBe("70.00");
  });
});
