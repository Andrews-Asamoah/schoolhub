import { desktopVersionError } from "../common/desktop-policy.js";
import { guardianOnlyLockedOut } from "../common/guards/guardian-access.js";
import { sendAccountVerification } from "./verification-mail.js";
import { nativeAuthOrigin, trustedAuthOrigins } from "./native-auth-origin.js";
import { originPolicy } from "../common/origin-policy.js";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { admin as adminPlugin, bearer, organization, twoFactor } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { isTemporaryPasswordExpired } from "../common/guards/password-change.js";
import { schoolAdminTwoFactorRequired } from "../common/guards/two-factor.js";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PLATFORM_STAFF_ROLE,
  passwordSchema,
  decodeStudentLoginIdentifier,
} from "@schoolhub/shared";

/** Better Auth endpoints that accept a brand-new password from the client. */
const PASSWORD_SETTING_PATHS = new Set(["/change-password", "/reset-password", "/set-password"]);

/** Platform super-admin sessions are short-lived: re-authenticate every working day. */
const SUPER_ADMIN_SESSION_SECONDS = 60 * 60 * 8;

type PrismaLike = Parameters<typeof prismaAdapter>[0];

interface SchoolSupportAuthDb {
  user: { findUnique(args: unknown): Promise<{ twoFactorEnabled: boolean } | null> };
  school: { findUnique(args: unknown): Promise<{ id: string; subdomain?: string } | null> };
  student: {
    findFirst(args: unknown): Promise<{ profile: { user: { email: string } } } | null>;
  };
  member: {
    findUnique(args: unknown): Promise<{ role: string; roles: string[]; banned: boolean } | null>;
  };
  userSupportImpersonation: {
    findFirst(args: unknown): Promise<{ id: string } | null>;
    updateMany(args: unknown): Promise<{ count: number }>;
  };
}

/**
 * Plugin endpoints SchuleHub does not use. Switched off so they cannot be
 * probed: get-totp-uri would re-reveal the authenticator secret, and the OTP
 * (email/SMS code) flow is not configured.
 */
const DISABLED_TWO_FACTOR_PATHS = new Set([
  "/two-factor/get-totp-uri",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
]);

/** Organization APIs used by the school switcher. All other plugin routes
 * bypass SchuleHub's tenant policies and are intentionally unavailable. */
const ALLOWED_ORGANIZATION_PATHS = new Set([
  "/organization/list",
  "/organization/set-active",
  "/organization/get-organization",
]);

// The Admin plugin is enabled only for its impersonation endpoint. Tenant roles
// are checked against the current membership in the auth hook below; its other
// global user-management permissions remain unavailable to school admins.
const impersonationAccess = createAccessControl(defaultStatements);
const regularAuthUser = impersonationAccess.newRole({ user: [], session: [] });
const schoolSupportAdmin = impersonationAccess.newRole({ user: ["impersonate"], session: [] });

/** Better Auth endpoints that change a user's second-factor setup; each is audited. */
const TWO_FACTOR_AUDITED: Record<string, string> = {
  "/two-factor/disable": "auth.two-factor.disabled",
  "/two-factor/generate-backup-codes": "auth.two-factor.backup-codes-regenerated",
};

/** Subset of the Prisma client used for security audit writes made from auth hooks. */
interface AuditDb {
  auditLog: { create: (args: unknown) => Promise<unknown> };
  member: {
    findFirst: (
      args: unknown,
    ) => Promise<{ organization: { school: { id: string } | null } } | null>;
  };
}

async function recordAuthAudit(
  db: AuditDb,
  entry: { userId: string; entityType: string; ip: string | null; userAgent: string | null },
) {
  const membership = await db.member.findFirst({
    where: { userId: entry.userId },
    select: { organization: { select: { school: { select: { id: true } } } } },
  });
  await db.auditLog.create({
    data: {
      userId: entry.userId,
      schoolId: membership?.organization.school?.id ?? null,
      action: "ACCESS_CHANGED",
      entityType: entry.entityType,
      entityId: entry.userId,
      ipAddress: entry.ip,
      userAgent: entry.userAgent?.slice(0, 300) ?? null,
    },
  });
}

export function createAuth(prisma: PrismaLike) {
  // The adapter's exported client type omits application-specific Prisma models.
  const schoolSupportDb = prisma as unknown as SchoolSupportAuthDb;
  const { trustedOrigins } = originPolicy(process.env);

  const cookieDomain = process.env.COOKIE_DOMAIN?.trim();
  const pendingTrustedDeviceAudits = new WeakMap<
    object,
    { userId: string; identifiers: Set<string> }
  >();

  return betterAuth({
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      // Accounts are provisioned by school staff only. Without this, anyone
      // could POST /api/auth/sign-up/email and create a free-standing user.
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) => sendAccountVerification(user.email, url),
      expiresIn: 3600,
      autoSignInAfterVerification: false,
      sendOnSignUp: false,
      sendOnSignIn: false,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh once a day
      additionalFields: {
        clientPlatform: { type: "string", required: false, defaultValue: "web", input: false },
        desktopDeviceId: { type: "string", required: false, input: false },
      },
    },
    // Throttle credential-guessing. Better Auth keeps counters in memory by
    // default; switch `storage` to "database" or secondary storage (Redis)
    // when running more than one API instance.
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/send-verification-email": { window: 3600, max: 3 },
        "/sign-in/email": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
        // Guessing a 6-digit code must be slow. (A per-account lockout in the
        // plugin backs this up across IP addresses.)
        "/two-factor/verify-totp": { window: 60, max: 5 },
        "/two-factor/verify-backup-code": { window: 60, max: 5 },
        "/two-factor/enable": { window: 60, max: 5 },
        "/two-factor/disable": { window: 60, max: 5 },
        "/two-factor/generate-backup-codes": { window: 60, max: 5 },
      },
    },
    // Enforce the same complexity rules on any endpoint that sets a password.
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const headers = ctx.request?.headers ?? ctx.headers;
        if (headers?.get("x-schoolhub-client") === "desktop" && ctx.path !== "/sign-out") {
          const message = desktopVersionError(headers.get("x-schoolhub-client-version"));
          if (message) throw new APIError("UPGRADE_REQUIRED", { code: "DESKTOP_UPDATE_REQUIRED", message });
        }
        // Student identifiers are sent as synthetic aliases so the public
        // resolver never discloses account email addresses. Resolve only inside
        // the credential check, and only against the school encoded in alias.
        if (ctx.path === "/sign-in/email") {
          const body = ctx.body as { email?: unknown } | undefined;
          const alias = typeof body?.email === "string"
            ? /^([a-z0-9][a-z0-9._+-]{0,119})@login\.([a-z0-9][a-z0-9-]{0,62})\.schoolhub\.invalid$/i.exec(body.email)
            : null;
          if (alias) {
            const [, encoded, subdomain] = alias;
            const identifier = decodeStudentLoginIdentifier(encoded!);
            const school = await schoolSupportDb.school.findUnique({
              where: { subdomain: subdomain!.toLowerCase() },
              select: { id: true },
            });
            if (school) {
              const student = await schoolSupportDb.student.findFirst({
                where: {
                  schoolId: school.id,
                  deletedAt: null,
                  OR: [
                    { username: identifier },
                    { admissionNumber: { equals: identifier, mode: "insensitive" } },
                  ],
                },
                select: { profile: { select: { user: { select: { email: true } } } } },
              });
              if (student) body!.email = student.profile.user.email;
            }
          }
        }
        if (ctx.path.startsWith("/organization/")) {
          if (!ALLOWED_ORGANIZATION_PATHS.has(ctx.path)) {
            throw new APIError("NOT_FOUND", { message: "Not found" });
          }
          const session = await getSessionFromCtx(ctx);
          if ((session?.user as { role?: string } | undefined)?.role === PLATFORM_STAFF_ROLE) {
            throw new APIError("FORBIDDEN", { message: "Platform staff can only use assigned school operations." });
          }
        }
        // Names of students and guardians are locked; this route would change them without any check.
        if (ctx.path === "/update-user") {
          throw new APIError("NOT_FOUND", { message: "Not found" });
        }
        if (ctx.path === "/send-verification-email") {
          const session = await getSessionFromCtx(ctx);
          if (!session || (session.user as { banned?: boolean }).banned) {
            throw new APIError("UNAUTHORIZED", { message: "Sign in to verify your own email address." });
          }
        }
        // The application recovery flow owns atomic token consumption, credential
        // lifecycle, session revocation and auditing. Do not expose a parallel reset path.
        if (ctx.path === "/request-password-reset" || ctx.path === "/reset-password" || ctx.path.startsWith("/reset-password/")) {
          throw new APIError("NOT_FOUND", { message: "Not found" });
        }
        if (DISABLED_TWO_FACTOR_PATHS.has(ctx.path)) {
          throw new APIError("NOT_FOUND", { message: "Not found" });
        }
        if (ctx.path === "/admin/impersonate-user") {
          const actor = ctx.context.session as {
            user?: { id: string; role?: string; banned?: boolean };
            session?: { activeOrganizationId?: string | null };
          } | undefined;
          const actorUser = actor?.user;
          const organizationId = actor?.session?.activeOrganizationId;
          const targetUserId = (ctx.body as { userId?: unknown } | undefined)?.userId;
          if (actorUser?.role !== "schoolSupportAdmin" || !organizationId || typeof targetUserId !== "string") {
            throw new APIError("FORBIDDEN", { message: "Only an authorized school administrator can start user support access." });
          }
          const [school, actorMember, targetMember, actorAccount] = await Promise.all([
            schoolSupportDb.school.findUnique({ where: { organizationId }, select: { id: true } }),
            schoolSupportDb.member.findUnique({ where: { organizationId_userId: { organizationId, userId: actorUser.id } }, select: { role: true, roles: true, banned: true } }),
            schoolSupportDb.member.findUnique({ where: { organizationId_userId: { organizationId, userId: targetUserId } }, select: { role: true, roles: true, banned: true } }),
            schoolSupportDb.user.findUnique({ where: { id: actorUser.id }, select: { twoFactorEnabled: true } }),
          ]);
          const actorRoles = actorMember ? [actorMember.role, ...actorMember.roles] : [];
          const targetRoles = targetMember ? [targetMember.role, ...targetMember.roles] : [];
          if (!school || !actorMember || actorMember.banned || !actorRoles.some((role) => role === "owner" || role === "admin")) {
            throw new APIError("FORBIDDEN", { message: "School administrator access is required." });
          }
          if (schoolAdminTwoFactorRequired() && !actorAccount?.twoFactorEnabled) {
            throw new APIError("FORBIDDEN", { message: "Two-factor authentication is required for school support impersonation." });
          }
          if (!targetMember || targetMember.banned || targetRoles.some((role) => role === "owner" || role === "admin" || role === "headteacher")) {
            throw new APIError("FORBIDDEN", { message: "Support impersonation is limited to active, non-administrator members of this school." });
          }
          const authorization = await schoolSupportDb.userSupportImpersonation.findFirst({
            where: {
              actorId: actorUser.id,
              targetUserId,
              schoolId: school.id,
              usedAt: null,
              endedAt: null,
              expiresAt: { gt: new Date() },
              ticket: { isInternal: true, submittedById: targetUserId, identityVerifiedAt: { not: null }, status: { in: ["OPEN", "IN_PROGRESS"] } },
            },
            orderBy: { startedAt: "desc" },
            select: { id: true },
          });
          if (!authorization) {
            throw new APIError("FORBIDDEN", { message: "An open, verified school support case is required before impersonating this user." });
          }
          const consumed = await schoolSupportDb.userSupportImpersonation.updateMany({
            where: { id: authorization.id, usedAt: null, expiresAt: { gt: new Date() } },
            data: { usedAt: new Date() },
          });
          if (!consumed.count) {
            throw new APIError("FORBIDDEN", { message: "This support authorization has already been used." });
          }
        }
        // An unused temporary password stops working after its expiry. Refuse
        // the sign-in itself so an expired credential can never open a session.
        if (ctx.path === "/sign-in/email") {
          const email = (ctx.body as { email?: unknown } | undefined)?.email;
          if (typeof email === "string") {
            const pending = await (prisma as unknown as {
              user: {
                findUnique: (args: unknown) => Promise<{
                  mustChangePassword: boolean;
                  temporaryPasswordExpiresAt: Date | null;
                } | null>;
              };
            }).user.findUnique({
              where: { email: email.trim().toLowerCase() },
              select: { mustChangePassword: true, temporaryPasswordExpiresAt: true },
            });
            if (pending && isTemporaryPasswordExpired(pending)) {
              throw new APIError("FORBIDDEN", {
                message:
                  "Your temporary password has expired. Ask your school administrator to issue a new one.",
              });
            }
          }
        }
        // Trusted-device bypass is deliberately limited to platform SuperAdmins.
        // Resolve the pending 2FA challenge from Better Auth's signed cookie: a
        // password-only login has no authenticated session yet at this point.
        if (
          ctx.path.startsWith("/two-factor/verify") &&
          (ctx.body as { trustDevice?: unknown } | undefined)?.trustDevice === true
        ) {
          const sessionUser = ctx.context.session?.user as
            | { id: string; role?: string }
            | undefined;
          let userId = sessionUser?.id;
          if (!userId) {
            const challengeCookie = ctx.context.createAuthCookie("two_factor");
            const challengeToken = await ctx.getSignedCookie(
              challengeCookie.name,
              ctx.context.secret,
            );
            if (challengeToken) {
              const challenge = await ctx.context.internalAdapter.findVerificationValue(
                challengeToken,
              );
              if (challenge && challenge.expiresAt > new Date()) userId = challenge.value;
            }
          }

          const account = userId
            ? await (prisma as unknown as {
                user: {
                  findUnique: (args: unknown) => Promise<{ role: string } | null>;
                };
              }).user.findUnique({
                where: { id: userId },
                select: { role: true },
              })
            : null;
          if (account?.role !== "superAdmin") {
            throw new APIError("FORBIDDEN", {
              message: "Trusted devices are available only to platform administrators.",
            });
          }
          const verificationDb = prisma as unknown as {
            verification: {
              findMany: (args: unknown) => Promise<{ identifier: string }[]>;
            };
          };
          const existingRecords = await verificationDb.verification.findMany({
            where: {
              value: userId,
              identifier: { startsWith: "trust-device-" },
            },
            select: { identifier: true },
          });
          pendingTrustedDeviceAudits.set(ctx.context, {
            userId: userId!,
            identifiers: new Set(existingRecords.map((record) => record.identifier)),
          });
        }
        if (!PASSWORD_SETTING_PATHS.has(ctx.path)) return;
        const candidate = (ctx.body as { newPassword?: unknown } | undefined)?.newPassword;
        const parsed = passwordSchema.safeParse(candidate);
        if (!parsed.success) {
          throw new APIError("BAD_REQUEST", {
            message: parsed.error.issues[0]?.message ?? "Password does not meet requirements",
          });
        }
      }),
      // Leave a trail whenever a second factor is switched on, off or reset.
      after: createAuthMiddleware(async (ctx) => {
        const returned = ctx.context.returned;
        const pendingTrust = pendingTrustedDeviceAudits.get(ctx.context);
        pendingTrustedDeviceAudits.delete(ctx.context);
        if (returned instanceof Error) return; // the request failed; nothing changed

        // Turning off 2FA must invalidate every trusted-device record, not only
        // the cookie on the browser performing the change. Otherwise an older
        // device cookie could bypass 2FA if the account later re-enables it.
        if (ctx.path === "/two-factor/disable") {
          const sessionUser = ctx.context.session?.user as { id: string } | undefined;
          if (sessionUser?.id) {
            try {
              await (prisma as unknown as {
                verification: { deleteMany: (args: unknown) => Promise<unknown> };
              }).verification.deleteMany({
                where: {
                  value: sessionUser.id,
                  identifier: { startsWith: "trust-device-" },
                },
              });
            } catch (error) {
              console.error("Trusted-device revocation after 2FA disable failed:", (error as Error).message);
            }
          }
        }

        if (pendingTrust && ctx.path.startsWith("/two-factor/verify")) {
          try {
            const verificationDb = prisma as unknown as {
              verification: {
                findMany: (args: unknown) => Promise<{ identifier: string }[]>;
              };
            };
            const trustedRecords = await verificationDb.verification.findMany({
              where: {
                value: pendingTrust.userId,
                identifier: { startsWith: "trust-device-" },
              },
              select: { identifier: true },
            });
            if (trustedRecords.some((record) => !pendingTrust.identifiers.has(record.identifier))) {
              await recordAuthAudit(prisma as unknown as AuditDb, {
                userId: pendingTrust.userId,
                entityType: "auth.two-factor.device-trusted",
                ip: ctx.request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
                userAgent: ctx.request?.headers.get("user-agent") ?? null,
              });
            }
          } catch (error) {
            // Trust must remain usable even if an audit write fails.
            console.error("Trusted-device audit write failed:", (error as Error).message);
          }
        }

        let entityType = TWO_FACTOR_AUDITED[ctx.path];
        const sessionUser = ctx.context.session?.user as
          | { id: string; twoFactorEnabled?: boolean }
          | undefined;
        // Confirming the first code while signed in completes enrolment.
        // (Verifying at sign-in has no session yet, so it is not matched.)
        if (ctx.path === "/two-factor/verify-totp" && sessionUser && !sessionUser.twoFactorEnabled) {
          entityType = "auth.two-factor.enabled";
        }
        if (!entityType || !sessionUser) return;

        try {
          await recordAuthAudit(prisma as unknown as AuditDb, {
            userId: sessionUser.id,
            entityType,
            ip: ctx.request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
            userAgent: ctx.request?.headers.get("user-agent") ?? null,
          });
        } catch (error) {
          // Never fail a completed security change because its audit write failed.
          console.error("Two-factor audit write failed:", (error as Error).message);
        }
      }),
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
          input: false,
        },
        // Set by the API when credentials are issued/reset; never writable
        // by the client (input: false) so it cannot be cleared via update-user.
        mustChangePassword: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
        // Unused administrator-issued passwords expire; guards and the sign-in
        // hook read this.
        temporaryPasswordExpiresAt: {
          type: "date",
          required: false,
          input: false,
        },
        // Exposed on the session so guards can refuse a banned account.
        banned: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    // Refuse to open a session for a banned account (sign-in, token refresh,
    // anything that creates one) and cap how long a super-admin stays signed in.
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            const headers = context?.request?.headers ?? context?.headers;
            const clientPlatform = headers?.get("x-schoolhub-client") === "desktop" ? "desktop" : "web";
            const account = await (prisma as unknown as {
              user: {
                findUnique: (args: unknown) => Promise<{ banned: boolean; role: string } | null>;
              };
            }).user.findUnique({
              where: { id: session.userId },
              select: { banned: true, role: true },
            });
            if (account?.banned) {
              throw new APIError("FORBIDDEN", { message: "This account has been suspended." });
            }
            const membership = await (prisma as unknown as {
              member: { findUnique: (args: unknown) => Promise<{ userId: string; role: string; roles: string[] } | null> };
            }).member.findUnique({ where: { userId: session.userId }, select: { userId: true, role: true, roles: true } });
            if (membership && (await guardianOnlyLockedOut(prisma, [membership])).has(session.userId)) {
              throw new APIError("FORBIDDEN", { message: "Your access has been deactivated. Please contact the school." });
            }
            const platformAccount = account?.role === "superAdmin" || account?.role === PLATFORM_STAFF_ROLE;
            if (platformAccount && clientPlatform === "desktop") {
              throw new APIError("FORBIDDEN", { code: "DESKTOP_SUPERADMIN_FORBIDDEN", message: "Platform administrators must use the web portal." });
            }
            if (platformAccount) {
              const cap = new Date(Date.now() + SUPER_ADMIN_SESSION_SECONDS * 1000);
              const expiresAt =
                session.expiresAt && session.expiresAt < cap ? session.expiresAt : cap;
              return { data: { ...session, expiresAt, clientPlatform } };
            }
            return { data: { ...session, clientPlatform } };
          },
        },
      },
    },
    trustedOrigins: (request) => trustedAuthOrigins(trustedOrigins, request),
    advanced: {
      // Exercise the same origin checks in tests and deployed environments.
      disableOriginCheck: false,
      useSecureCookies: process.env.NODE_ENV === "production",
      ...(cookieDomain
        ? { crossSubDomainCookies: { enabled: true, domain: cookieDomain } }
        : {}),
    },
    plugins: [
      nativeAuthOrigin,
      adminPlugin({
        ac: impersonationAccess,
        roles: { user: regularAuthUser, schoolSupportAdmin },
        adminRoles: ["schoolSupportAdmin"],
        impersonationSessionDuration: 30 * 60,
      }),
      organization({
        allowUserToCreateOrganization: false,
        disableOrganizationDeletion: true,
      }), // each school = one organization; only switcher reads are exposed above
      bearer(), // token auth for mobile and desktop
      twoFactor({
        issuer: process.env.TWO_FACTOR_ISSUER ?? "SchuleHub",
        totpOptions: { digits: 6, period: 30 },
        backupCodeOptions: { amount: 10, length: 10, storeBackupCodes: "encrypted" },
        // Five wrong codes in a row locks the account's second factor for 15
        // minutes, across every device and challenge.
        accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 15 * 60 },
        // The password step must be completed again if the code isn't entered within 5 minutes.
        twoFactorCookieMaxAge: 5 * 60,
        // Trust is explicit opt-in and expires after 30 days. The server hook
        // above restricts the option to platform SuperAdmins.
        trustDeviceMaxAge: 30 * 24 * 60 * 60,
      }),
    ],
  });
}
