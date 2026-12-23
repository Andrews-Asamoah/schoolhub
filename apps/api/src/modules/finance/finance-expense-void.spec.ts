import { describe, expect, it, vi } from "vitest";
import { FinanceService } from "./finance.service.js";

function setup(expense: { voidedAt: Date | null }, matches: unknown[] = []) {
  const post = vi.fn().mockResolvedValue({});
  const update = vi.fn().mockResolvedValue({});
  const tx = {
    $executeRaw: vi.fn(),
    expense: { findFirst: vi.fn().mockResolvedValue({ id: "e", date: new Date("2026-12-01"), description: "Chalk", voucherNumber: "PV-1", ...expense }), update },
    transaction: { findMany: vi.fn().mockResolvedValue([{ amount: 40, category: "OTHER", debitAccountId: "cost", creditAccountId: "cash", bankMatches: matches }]) },
  };
  const service = Object.assign(Object.create(FinanceService.prototype), {
    prisma: { client: { $transaction: (run: (value: typeof tx) => unknown) => run(tx) } },
    postingService: { post }, assertPostingDate: vi.fn(), writeAudit: vi.fn(),
  }) as FinanceService;
  return { post, update, run: () => service.voidExpense("school", "user", "e", "Entered twice") };
}

describe("voiding an expense", () => {
  it("posts the opposite entry and marks the record", async () => {
    const { post, update, run } = setup({ voidedAt: null });
    await run();
    expect(post.mock.calls[0]![1]).toMatchObject({ amount: 40, debitAccountId: "cash", creditAccountId: "cost" });
    expect(update).toHaveBeenCalled();
  });
  it("refuses a second void", async () => {
    const { post, run } = setup({ voidedAt: new Date() });
    await expect(run()).rejects.toThrow("already been voided");
    expect(post).not.toHaveBeenCalled();
  });
  it("refuses a bank-matched expense", async () => {
    const { post, run } = setup({ voidedAt: null }, [{}]);
    await expect(run()).rejects.toThrow("bank reconciliation");
    expect(post).not.toHaveBeenCalled();
  });
});
