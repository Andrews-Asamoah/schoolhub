import { PLATFORM_STAFF_ROLE } from "@schoolhub/shared";

/** The role the API and the admin screens require, compared exactly. */
export const SUPER_ADMIN_ROLE = "superAdmin";
const KNOWN_ROLES = ["user", SUPER_ADMIN_ROLE, PLATFORM_STAFF_ROLE, "schoolSupportAdmin"];

const ADMIN_LINK = /^\/admin(?:[/?#]|$)/;

export interface SignedInUser {
  role?: string | null;
  mustChangePassword?: boolean | null;
}

/** The pages a signed-in person can be sent to. Kept as a closed list so the router can check them. */
export type HomeRoute = "/change-password" | "/admin/schools" | "/admin/dashboard" | "/dashboard";

export type Destination =
  | { kind: "route"; to: HomeRoute }
  | { kind: "href"; href: string }
  | { kind: "problem"; message: string };

/** The real role a differently spelled one ("superadmin", "Super_Admin") stands for, or null. */
export function roleSpelledWrong(role: string | null | undefined): string | null {
  if (!role || KNOWN_ROLES.includes(role)) return null;
  const squashed = role.trim().toLowerCase().replace(/[\s_-]+/g, "");
  return KNOWN_ROLES.find((known) => known.toLowerCase() === squashed) ?? null;
}

/**
 * Where a signed-in person belongs. The API compares roles exactly, so a role spelled differently would
 * be treated as an ordinary school user and quietly sent to the school dashboard; that is reported as a
 * problem instead, so the person is told rather than left wondering why they landed there.
 */
export function signedInDestination(
  user: SignedInUser | undefined,
  options: { returnTo?: string | null; feesSchool?: string | null } = {},
): Destination {
  const intended = roleSpelledWrong(user?.role);
  if (intended) {
    return {
      kind: "problem",
      message: `You signed in, but your account's role is saved as “${user?.role}” instead of “${intended}”, so SchoolHub can't tell where to send you. Ask a platform administrator, or whoever looks after the database, to correct the role.`,
    };
  }
  if (user?.mustChangePassword) return { kind: "route", to: "/change-password" };
  if (user?.role === PLATFORM_STAFF_ROLE) return { kind: "route", to: "/admin/schools" };
  // Privileged accounts always enter the platform portal, even after an expired-session redirect from a school
  // page: they may resume an /admin deep link, never a school page.
  if (user?.role === SUPER_ADMIN_ROLE) {
    return options.returnTo && ADMIN_LINK.test(options.returnTo)
      ? { kind: "href", href: options.returnTo }
      : { kind: "route", to: "/admin/dashboard" };
  }
  if (options.returnTo) return { kind: "href", href: options.returnTo };
  if (options.feesSchool) return { kind: "href", href: `/guardian-fees?school=${encodeURIComponent(options.feesSchool)}` };
  return { kind: "route", to: "/dashboard" };
}

const GENERIC_SIGN_IN_FAILURE = "Sign-in failed. Check your details and try again.";

/** What to show for a rejected sign-in; never an empty string, which would show nothing at all. */
export function signInErrorMessage(error: { status?: number; message?: string | null } | undefined): string {
  const status = error?.status ?? 0;
  if (status === 429) return "Too many sign-in attempts from this network. Wait a minute, then try again.";
  if (status >= 500) return "The school server couldn’t complete sign-in. Try again or contact your administrator.";
  return error?.message?.trim() || GENERIC_SIGN_IN_FAILURE;
}

export type TwoFactorStart = { kind: "none" } | { kind: "challenge" } | { kind: "unavailable"; message: string };

/**
 * The password was accepted; does the account now need a code? An account switched to two-step verification
 * without an authenticator lists no methods, and a code box for it could never succeed.
 */
export function twoFactorStart(data: unknown): TwoFactorStart {
  const response = data as { twoFactorRedirect?: boolean; twoFactorMethods?: unknown } | null | undefined;
  if (!response?.twoFactorRedirect) return { kind: "none" };
  if (Array.isArray(response.twoFactorMethods) && response.twoFactorMethods.length === 0) {
    return {
      kind: "unavailable",
      message: "Two-step verification is switched on for this account, but no authenticator is set up. Ask a platform administrator to reset it.",
    };
  }
  return { kind: "challenge" };
}

export type SessionCheck = { ok: true; user: SignedInUser } | { ok: false; message: string };

/**
 * After a sign-in the server accepted, make sure the browser really holds a session before navigating, and
 * route on the user the session reports (the one every page checks) rather than the sign-in reply. Without
 * this, a browser that refuses the cookie sends the person on to a page that immediately bounces them back to
 * the sign-in form with no explanation.
 */
export async function confirmSession(
  getSession: () => Promise<{ data?: { user?: SignedInUser | null } | null }>,
  signedInUser?: SignedInUser,
): Promise<SessionCheck> {
  let sessionUser: SignedInUser | null | undefined;
  try {
    sessionUser = (await getSession()).data?.user;
  } catch {
    return { ok: false, message: "You signed in, but SchoolHub couldn’t confirm your session. Check your connection and try again." };
  }
  if (!sessionUser) {
    return {
      ok: false,
      message: "You signed in, but this browser didn’t keep the session. Make sure cookies are allowed for this site, then try again.",
    };
  }
  return { ok: true, user: { ...signedInUser, ...sessionUser } };
}
