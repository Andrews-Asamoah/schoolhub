import { describe, expect, it, vi } from "vitest";
import { BulkPaymentsController } from "./bulk-payments.controller.js";

function setup() {
  const recordPayment = vi.fn().mockResolvedValue({});
  const bill = { id: "b", studentId: "s", billNumber: "INV-1", student: { admissionNumber: "1", profile: null }, class: null, feeStructure: null,
    items: [{ id: "i", balanceAmount: 100, description: "Tuition", feeItem: null }] };
  const client = { bill: { findMany: vi.fn().mockResolvedValue([bill]) },
    payment: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null) } };
  const controller = new BulkPaymentsController({ client } as never, { recordPayment } as never);
  const upload = (amount: number, references: string[]) => controller.upload({ id: "school" } as never, { id: "user" } as never, {
    commit: true, rows: references.map(reference => ({ billNumber: "INV-1", paymentDate: "2026-01-05", method: "cash", reference, amounts: { Tuition: amount } })) });
  return { recordPayment, upload };
}

describe("bulk fee payments", () => {
  it("records a valid row against its fee category", async () => {
    const { recordPayment, upload } = setup();
    await upload(40, ["R1"]);
    expect(recordPayment.mock.calls[0]![2]).toMatchObject({ amount: 40, allocations: [{ billItemId: "i", amount: 40 }] });
  });
  it("saves nothing when rows together exceed what is owed", async () => {
    const { recordPayment, upload } = setup();
    const result = await upload(60, ["R1", "R2"]);
    expect(result.valid).toBe(false);
    expect(recordPayment).not.toHaveBeenCalled();
  });
});
