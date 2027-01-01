import { describe, expect, it } from "vitest";
import { recordPaymentSchema } from "@schoolhub/shared";

const payment = { studentId: "s", amount: 40, paymentMethod: "CASH", paymentDate: "2026-10-05" };

describe("HTTP payment requests", () => {
  const schema = recordPaymentSchema.required({ idempotencyKey: true });
  it("are refused without an idempotency key", () => {
    expect(schema.safeParse(payment).success).toBe(false);
    expect(schema.safeParse({ ...payment, idempotencyKey: "a-unique-key-1" }).success).toBe(true);
  });
});
