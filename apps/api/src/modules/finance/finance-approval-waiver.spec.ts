import { describe, expect, it } from "vitest";
import { FinanceApprovalSettingsService } from "./finance-approval-settings.service.js";

const service = new FinanceApprovalSettingsService({ client: {
  $transaction: async () => undefined,
  financeApprovalSetting: { findMany: async () => [] },
} } as never);
const actor = { id: "u" } as never;
const off = { required: false, approverRoles: [], reason: "Only one finance officer this term" } as never;

describe("switching off payroll review", () => {
  it("is refused to an administrator", async () => {
    await expect(service.update("s", actor, "admin", false, "PAYROLL_RUN", off)).rejects.toThrow(/school owner/);
  });

  it("needs a reason, even from the owner", async () => {
    await expect(service.update("s", actor, "owner", false, "PAYROLL_RUN", { required: false, approverRoles: [] }))
      .rejects.toThrow(/reason/);
  });

  it("stays available to the owner", async () => {
    await expect(service.update("s", actor, "owner", false, "PAYROLL_RUN", off)).resolves.toBeDefined();
  });
});
