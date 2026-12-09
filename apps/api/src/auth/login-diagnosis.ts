import { isTemporaryPasswordExpired } from "../common/guards/password-change.js";

/** The values `users.role` may hold. The web app and the API compare against these exactly. */
export const KNOWN_ROLES = ["user", "superAdmin", "platformStaff", "schoolSupportAdmin"] as const;
const PLATFORM_ROLES = new Set(["superAdmin", "platformStaff"]);

export interface DiagnosedUser {
  id: string;
  email: string;
  role: string;
  banned: boolean | null;
  banExpires: Date | null;
  mustChangePassword: boolean;
  temporaryPasswordExpiresAt: Date | null;
  twoFactorEnabled: boolean | null;
}

/** What is stored about the people who match an address, with nothing secret in it. */
export interface LoginSnapshot {
  /** The address as typed. */
  email: string;
  /** Every account whose address matches ignoring case. */
  users: DiagnosedUser[];
  credentials: { userId: string; hash: string | null }[];
  twoFactorUserIds: string[];
  memberships: { userId: string; organizationId: string }[];
  now?: Date;
}

export type FindingLevel = "ok" | "info" | "problem";
export interface Finding {
  level: FindingLevel;
  code: string;
  message: string;
  /** What to do about it, when there is something to do. */
  fix?: string;
}

/** Which password-hashing scheme a stored hash is, without revealing anything about the password. */
export function hashFormat(hash: string | null | undefined): "better-auth" | "bcrypt" | "argon2" | "missing" | "unknown" {
  if (!hash) return "missing";
  if (/^\$2[aby]\$/.test(hash)) return "bcrypt";
  if (hash.startsWith("$argon2")) return "argon2";
  // Better Auth stores scrypt as "<salt hex>:<key hex>".
  if (/^[0-9a-f]+:[0-9a-f]+$/i.test(hash)) return "better-auth";
  return "unknown";
}

/** The canonical role this value is a different spelling of, or null if it is exact or unrelated. */
export function roleVariantOf(role: string): string | null {
  if ((KNOWN_ROLES as readonly string[]).includes(role)) return null;
  const squashed = role.trim().toLowerCase().replace(/[\s_-]+/g, "");
  return KNOWN_ROLES.find((known) => known.toLowerCase() === squashed) ?? null;
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

/**
 * Explains why an account can or cannot sign in, and where it will land. It looks only at stored data:
 * the rate limit (5 attempts a minute for each network address) and the browser's cookie settings cannot be
 * seen from here, so a clean result says so rather than promising that sign-in will work.
 */
export function diagnoseLogin(snapshot: LoginSnapshot): { findings: Finding[]; problems: number; verdict: string } {
  const findings: Finding[] = [];
  const add = (level: FindingLevel, code: string, message: string, fix?: string) => findings.push({ level, code, message, fix });
  const now = snapshot.now ?? new Date();
  const typed = snapshot.email.trim();

  if (snapshot.users.length === 0) {
    add("problem", "NO_ACCOUNT", `No account matches ${typed}, even ignoring capital letters.`, "Check the spelling, or create the account.");
    return { findings, problems: 1, verdict: "There is no such account." };
  }
  if (snapshot.users.length > 1) {
    add("problem", "DUPLICATE_EMAILS", `${snapshot.users.length} accounts share this address apart from capital letters: ${snapshot.users.map((user) => user.email).join(", ")}.`, "Keep one account, then lower-case the address of the other.");
  }

  for (const user of snapshot.users) {
    const who = snapshot.users.length > 1 ? `[${user.email}] ` : "";
    if (user.email !== user.email.toLowerCase()) {
      add("problem", "EMAIL_NOT_LOWERCASE", `${who}The address is stored as "${user.email}". Sign-in looks up the lower-case address, so this account can never sign in, even with the right password.`, `UPDATE users SET email = lower(email) WHERE id = ${quote(user.id)};`);
    } else {
      add("ok", "EMAIL_OK", `${who}The address is stored in lower case.`);
    }

    const variant = roleVariantOf(user.role);
    if (variant) {
      add("problem", "ROLE_SPELLING", `${who}The role is stored as "${user.role}", not "${variant}". The app compares exactly, so this account is treated as an ordinary school user and sent to the school dashboard.`, `UPDATE users SET role = ${quote(variant)} WHERE id = ${quote(user.id)};`);
    } else if (!(KNOWN_ROLES as readonly string[]).includes(user.role)) {
      add("info", "ROLE_UNKNOWN", `${who}The role "${user.role}" is not one the app knows (${KNOWN_ROLES.join(", ")}); it will be treated as an ordinary user.`);
    } else {
      add("ok", "ROLE_OK", `${who}The role is "${user.role}".`);
    }

    if (user.banned && (!user.banExpires || user.banExpires > now)) {
      add("problem", "BANNED", `${who}The account is suspended${user.banExpires ? ` until ${user.banExpires.toISOString()}` : ""}.`, "Lift the suspension if it was a mistake.");
    }

    const credential = snapshot.credentials.find((candidate) => candidate.userId === user.id);
    const format = credential ? hashFormat(credential.hash) : "missing";
    if (!credential) {
      add("problem", "NO_PASSWORD_ACCOUNT", `${who}There is no email-and-password login for this account, so the password cannot work.`, "Issue a new password for the account.");
    } else if (format === "missing") {
      add("problem", "NO_PASSWORD", `${who}The login has no password saved.`, "Issue a new password for the account.");
    } else if (format !== "better-auth") {
      add("problem", "PASSWORD_HASH_FORMAT", `${who}The saved password is in a different format (${format}) from the one the app reads, so no password can ever match.`, "Issue a new password for the account.");
    } else {
      add("ok", "PASSWORD_OK", `${who}A password is saved in the right format. This check cannot tell whether it is the right password.`);
    }

    if (user.mustChangePassword) {
      if (isTemporaryPasswordExpired({ mustChangePassword: true, temporaryPasswordExpiresAt: user.temporaryPasswordExpiresAt }, now)) {
        add("problem", "TEMP_PASSWORD_EXPIRED", `${who}The temporary password has expired, so sign-in is refused.`, "Issue a new temporary password.");
      } else {
        add("info", "MUST_CHANGE_PASSWORD", `${who}The person will be asked to choose a new password straight after signing in.`);
      }
    }

    const hasSecret = snapshot.twoFactorUserIds.includes(user.id);
    if (user.twoFactorEnabled && !hasSecret) {
      add("problem", "TWO_FACTOR_BROKEN", `${who}Two-step verification is switched on but no authenticator is saved, so the code step can never succeed.`, `pnpm --filter @schoolhub/api reset-2fa ${user.email.toLowerCase()}`);
    } else if (user.twoFactorEnabled) {
      add("ok", "TWO_FACTOR_OK", `${who}Two-step verification is set up.`);
    } else if (PLATFORM_ROLES.has(user.role) && !user.mustChangePassword) {
      add("info", "TWO_FACTOR_SETUP_NEEDED", `${who}Platform accounts must use two-step verification, so after signing in the person is taken to set it up.`);
    }

    if (!PLATFORM_ROLES.has(user.role)) {
      const schools = new Set(snapshot.memberships.filter((membership) => membership.userId === user.id).map((membership) => membership.organizationId));
      if (schools.size === 0 && !roleVariantOf(user.role)) {
        add("problem", "NO_SCHOOL", `${who}The account belongs to no school, so the dashboard shows "No school workspace linked".`, "Add the account to its school.");
      } else if (schools.size > 1) {
        add("problem", "MULTIPLE_SCHOOLS", `${who}The account belongs to ${schools.size} schools; accounts cannot be shared across schools.`, "Keep one membership.");
      }
    }
  }

  const problems = findings.filter((finding) => finding.level === "problem").length;
  return {
    findings,
    problems,
    verdict: problems
      ? `${problems} problem${problems === 1 ? "" : "s"} found that stop this account signing in or sending it to the right page.`
      : "Nothing is wrong with the stored account. If sign-in still fails, look at the rate limit (5 attempts a minute for each network address, which a shared school network can reach) and whether the browser keeps the sign-in cookie.",
  };
}
