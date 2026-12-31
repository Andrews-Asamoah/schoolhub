import { describe, expect, it, vi } from "vitest";
import { hashPassword } from "better-auth/crypto";
import { FinanceStepUpService } from "./finance-step-up.service.js";

async function make(twoFactorEnabled: boolean, verifyTOTP = vi.fn(async () => ({}))) {
  const password = await hashPassword("correct horse battery");
  const service = new FinanceStepUpService({ client: {
    user: { findUnique: async () => ({ twoFactorEnabled }) },
    account: { findFirst: async () => ({ password }) },
  } } as never, { api: { verifyTOTP } } as never);
  return { service, verifyTOTP };
}

describe("payroll step-up", () => {
  it("requires the authenticator code when 2FA is on, even with a right password", async () => {
    const { service } = await make(true);
    await expect(service.verify("u", {}, { password: "correct horse battery" })).rejects.toThrow(/authenticator/);
  });

  it("passes the session headers and code to Better Auth", async () => {
    const { service, verifyTOTP } = await make(true);
    await service.verify("u", { cookie: "a=b" }, { totpCode: "123456" });
    expect(verifyTOTP).toHaveBeenCalledWith(expect.objectContaining({ body: { code: "123456" } }));
  });

  it("refuses a rejected code", async () => {
    const { service } = await make(true, vi.fn(async () => { throw new Error("no"); }));
    await expect(service.verify("u", {}, { totpCode: "000000" })).rejects.toThrow(/not accepted/);
  });

  it("checks the password when 2FA is off", async () => {
    const { service } = await make(false);
    await expect(service.verify("u", {}, { password: "wrong" })).rejects.toThrow(/incorrect/);
    await expect(service.verify("u", {}, { password: "correct horse battery" })).resolves.toBeUndefined();
  });
});
