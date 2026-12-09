import { describe, expect, it, vi } from "vitest";
import { confirmSession, roleSpelledWrong, signedInDestination, signInErrorMessage, twoFactorStart } from "./sign-in-outcome";

describe("signedInDestination", () => {
  it("sends each kind of account to its own home", () => {
    expect(signedInDestination({ role: "superAdmin" })).toEqual({ kind: "route", to: "/admin/dashboard" });
    expect(signedInDestination({ role: "platformStaff" })).toEqual({ kind: "route", to: "/admin/schools" });
    expect(signedInDestination({ role: "user" })).toEqual({ kind: "route", to: "/dashboard" });
    expect(signedInDestination({ role: "schoolSupportAdmin" })).toEqual({ kind: "route", to: "/dashboard" });
    expect(signedInDestination(undefined)).toEqual({ kind: "route", to: "/dashboard" });
  });
  it("asks for a new password before anything else", () => {
    expect(signedInDestination({ role: "superAdmin", mustChangePassword: true })).toEqual({ kind: "route", to: "/change-password" });
  });
  it("honours a return address, except that platform staff always start at their schools", () => {
    expect(signedInDestination({ role: "user" }, { returnTo: "/fees" })).toEqual({ kind: "href", href: "/fees" });
    expect(signedInDestination({ role: "platformStaff" }, { returnTo: "/fees" })).toEqual({ kind: "route", to: "/admin/schools" });
  });
  it("lets a superadmin resume an admin page but never a school page", () => {
    expect(signedInDestination({ role: "superAdmin" }, { returnTo: "/admin/audit" })).toEqual({ kind: "href", href: "/admin/audit" });
    expect(signedInDestination({ role: "superAdmin" }, { returnTo: "/admin?tab=x" })).toEqual({ kind: "href", href: "/admin?tab=x" });
    expect(signedInDestination({ role: "superAdmin" }, { returnTo: "/dashboard" })).toEqual({ kind: "route", to: "/admin/dashboard" });
    expect(signedInDestination({ role: "superAdmin" }, { returnTo: "/administrators" })).toEqual({ kind: "route", to: "/admin/dashboard" });
  });
  it("continues a guardian to the fees page of their school", () => {
    expect(signedInDestination({ role: "user" }, { feesSchool: "my school" })).toEqual({ kind: "href", href: "/guardian-fees?school=my%20school" });
  });
  it("reports a misspelled platform role instead of quietly sending the person to the school dashboard", () => {
    for (const role of ["superadmin", "SuperAdmin", "super_admin", " superAdmin "]) {
      const destination = signedInDestination({ role });
      expect(destination.kind).toBe("problem");
      expect(destination.kind === "problem" && destination.message).toContain("“superAdmin”");
    }
    expect(signedInDestination({ role: "platformstaff" }).kind).toBe("problem");
  });
  it("does not mistake an unrelated role for a misspelling", () => {
    expect(signedInDestination({ role: "auditor" })).toEqual({ kind: "route", to: "/dashboard" });
  });
});

describe("roleSpelledWrong", () => {
  it("names the real role, and only for a variant", () => {
    expect(roleSpelledWrong("superadmin")).toBe("superAdmin");
    expect(roleSpelledWrong("superAdmin")).toBeNull();
    expect(roleSpelledWrong("teacher")).toBeNull();
    expect(roleSpelledWrong(null)).toBeNull();
  });
});

describe("signInErrorMessage", () => {
  it("passes on the server's message for a refusal such as a wrong password or a suspension", () => {
    expect(signInErrorMessage({ status: 401, message: "Invalid email or password" })).toBe("Invalid email or password");
  });
  it("explains the rate limit instead of repeating the server's terse line", () => {
    expect(signInErrorMessage({ status: 429, message: "Too many requests. Please try again later." })).toMatch(/wait a minute/i);
  });
  it("reports a server fault in plain words", () => {
    expect(signInErrorMessage({ status: 503, message: "Bad gateway" })).toMatch(/server couldn.t complete sign-in/);
  });
  it("never returns something empty, which the page would show as no error at all", () => {
    for (const message of ["", "   ", undefined, null]) {
      expect(signInErrorMessage({ status: 400, message }).length).toBeGreaterThan(10);
    }
    expect(signInErrorMessage(undefined).length).toBeGreaterThan(10);
  });
});

describe("twoFactorStart", () => {
  it("does nothing for a normal sign-in", () => {
    expect(twoFactorStart({ token: "t", user: {} })).toEqual({ kind: "none" });
    expect(twoFactorStart(null)).toEqual({ kind: "none" });
  });
  it("asks for a code when a method is available", () => {
    expect(twoFactorStart({ twoFactorRedirect: true, twoFactorMethods: ["totp"] })).toEqual({ kind: "challenge" });
  });
  it("still asks for a code when the server does not list methods", () => {
    expect(twoFactorStart({ twoFactorRedirect: true })).toEqual({ kind: "challenge" });
  });
  it("explains an account that has two-step verification on but no authenticator", () => {
    const start = twoFactorStart({ twoFactorRedirect: true, twoFactorMethods: [] });
    expect(start.kind).toBe("unavailable");
    expect(start.kind === "unavailable" && start.message).toMatch(/no authenticator is set up/);
  });
});

describe("confirmSession", () => {
  it("routes on the session's user, filling gaps from the sign-in reply", async () => {
    const result = await confirmSession(async () => ({ data: { user: { role: "superAdmin" } } }), { role: "user", mustChangePassword: true });
    expect(result).toEqual({ ok: true, user: { role: "superAdmin", mustChangePassword: true } });
  });
  it("says so when the browser did not keep the session", async () => {
    for (const reply of [{ data: null }, { data: {} }, {}]) {
      const result = await confirmSession(async () => reply, { role: "superAdmin" });
      expect(result.ok).toBe(false);
      expect(!result.ok && result.message).toMatch(/cookies are allowed/);
    }
  });
  it("tells a connection failure apart from a refused cookie", async () => {
    const result = await confirmSession(vi.fn().mockRejectedValue(new Error("offline")));
    expect(!result.ok && result.message).toMatch(/check your connection/i);
  });
});
