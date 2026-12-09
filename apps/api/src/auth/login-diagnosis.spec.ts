import { describe, expect, it } from "vitest";
import { diagnoseLogin, hashFormat, roleVariantOf, type DiagnosedUser, type LoginSnapshot } from "./login-diagnosis.js";

const scrypt = "a".repeat(32) + ":" + "b".repeat(128);
const user = (over: Partial<DiagnosedUser> = {}): DiagnosedUser => ({
  id: "u1", email: "sam@example.test", role: "superAdmin", banned: false, banExpires: null,
  mustChangePassword: false, temporaryPasswordExpiresAt: null, twoFactorEnabled: true, ...over,
});
const snap = (over: Partial<LoginSnapshot> = {}, u: Partial<DiagnosedUser> = {}): LoginSnapshot => ({
  email: "sam@example.test", users: [user(u)], credentials: [{ userId: "u1", hash: scrypt }],
  twoFactorUserIds: ["u1"], memberships: [], now: new Date("2026-12-08T12:00:00Z"), ...over,
});
const codes = (s: LoginSnapshot) => diagnoseLogin(s).findings.filter((f) => f.level === "problem").map((f) => f.code);

describe("diagnoseLogin", () => {
  it("finds nothing wrong with a healthy platform account, and says what it cannot see", () => {
    const result = diagnoseLogin(snap());
    expect(result.problems).toBe(0);
    expect(result.verdict).toMatch(/rate limit/);
    expect(result.verdict).toMatch(/cookie/);
  });
  it("reports an address that matches nothing", () => {
    expect(codes(snap({ users: [] }))).toEqual(["NO_ACCOUNT"]);
  });
  it("catches an address stored with capital letters, which can never sign in", () => {
    const result = diagnoseLogin(snap({ users: [user({ email: "Sam@Example.test" })] }));
    const finding = result.findings.find((f) => f.code === "EMAIL_NOT_LOWERCASE")!;
    expect(finding.level).toBe("problem");
    expect(finding.fix).toBe("UPDATE users SET email = lower(email) WHERE id = 'u1';");
  });
  it("catches a role spelled differently from the one the app compares against", () => {
    for (const role of ["superadmin", "SuperAdmin", "super_admin", " superAdmin "]) {
      const finding = diagnoseLogin(snap({}, { role })).findings.find((f) => f.code === "ROLE_SPELLING");
      expect(finding?.fix).toBe("UPDATE users SET role = 'superAdmin' WHERE id = 'u1';");
    }
  });
  it("does not call an exact role or an unrelated one a spelling problem", () => {
    expect(codes(snap())).not.toContain("ROLE_SPELLING");
    const unknown = diagnoseLogin(snap({}, { role: "teacher" }));
    expect(unknown.findings.find((f) => f.code === "ROLE_UNKNOWN")?.level).toBe("info");
  });
  it("catches a suspended account, but not one whose suspension has ended", () => {
    expect(codes(snap({}, { banned: true }))).toContain("BANNED");
    expect(codes(snap({}, { banned: true, banExpires: new Date("2026-12-01T00:00:00Z") }))).not.toContain("BANNED");
    expect(codes(snap({}, { banned: true, banExpires: new Date("2027-01-01T00:00:00Z") }))).toContain("BANNED");
  });
  it("catches missing and wrongly formatted passwords without ever echoing the hash", () => {
    expect(codes(snap({ credentials: [] }))).toContain("NO_PASSWORD_ACCOUNT");
    expect(codes(snap({ credentials: [{ userId: "u1", hash: null }] }))).toContain("NO_PASSWORD");
    const bcrypt = diagnoseLogin(snap({ credentials: [{ userId: "u1", hash: "$2b$10$abcdefghijklmnopqrstuv" }] }));
    expect(bcrypt.findings.map((f) => f.code)).toContain("PASSWORD_HASH_FORMAT");
    expect(JSON.stringify(bcrypt)).not.toContain("abcdefghijklmnopqrstuv");
  });
  it("catches two-step verification switched on with no authenticator, and offers the recovery command", () => {
    const result = diagnoseLogin(snap({ twoFactorUserIds: [] }));
    expect(result.findings.find((f) => f.code === "TWO_FACTOR_BROKEN")?.fix).toBe("pnpm --filter @schoolhub/api reset-2fa sam@example.test");
  });
  it("tells a platform account without two-step verification it will be sent to set it up", () => {
    const result = diagnoseLogin(snap({ twoFactorUserIds: [] }, { twoFactorEnabled: false }));
    expect(result.findings.find((f) => f.code === "TWO_FACTOR_SETUP_NEEDED")?.level).toBe("info");
    expect(result.problems).toBe(0);
  });
  it("separates a temporary password still to be changed from one that has expired", () => {
    const fresh = diagnoseLogin(snap({}, { mustChangePassword: true, temporaryPasswordExpiresAt: new Date("2026-12-09T00:00:00Z") }));
    expect(fresh.findings.map((f) => f.code)).toContain("MUST_CHANGE_PASSWORD");
    expect(codes(snap({}, { mustChangePassword: true, temporaryPasswordExpiresAt: new Date("2026-12-07T00:00:00Z") }))).toContain("TEMP_PASSWORD_EXPIRED");
  });
  it("catches a school account with no school, or more than one", () => {
    const school = { role: "user", twoFactorEnabled: false };
    expect(codes(snap({ memberships: [] }, school))).toContain("NO_SCHOOL");
    expect(codes(snap({ memberships: [{ userId: "u1", organizationId: "o1" }] }, school))).toEqual([]);
    expect(codes(snap({ memberships: [{ userId: "u1", organizationId: "o1" }, { userId: "u1", organizationId: "o2" }] }, school))).toContain("MULTIPLE_SCHOOLS");
  });
  it("does not ask a platform account for a school", () => {
    expect(codes(snap())).not.toContain("NO_SCHOOL");
  });
  it("flags two accounts that differ only by capitals", () => {
    const result = diagnoseLogin(snap({ users: [user(), user({ id: "u2", email: "SAM@example.test" })], credentials: [{ userId: "u1", hash: scrypt }, { userId: "u2", hash: scrypt }], twoFactorUserIds: ["u1", "u2"] }));
    expect(result.findings.map((f) => f.code)).toContain("DUPLICATE_EMAILS");
  });
});

describe("hashFormat", () => {
  it("recognises the formats it cares about", () => {
    expect(hashFormat(scrypt)).toBe("better-auth");
    expect(hashFormat("$2a$10$xyz")).toBe("bcrypt");
    expect(hashFormat("$argon2id$v=19$m=1")).toBe("argon2");
    expect(hashFormat("plaintext")).toBe("unknown");
    expect(hashFormat(null)).toBe("missing");
    expect(hashFormat("")).toBe("missing");
  });
});

describe("roleVariantOf", () => {
  it("names the real role a misspelling stands for", () => {
    expect(roleVariantOf("platformstaff")).toBe("platformStaff");
    expect(roleVariantOf("School-Support-Admin")).toBe("schoolSupportAdmin");
    expect(roleVariantOf("superAdmin")).toBeNull();
    expect(roleVariantOf("auditor")).toBeNull();
  });
});
