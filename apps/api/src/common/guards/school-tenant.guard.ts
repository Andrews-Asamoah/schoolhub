import { assertDesktopSchoolRole, assertDesktopVersion, desktopEntitled, isDesktopRequest, DESKTOP_ACCESS_DISABLED } from "../desktop-policy.js";
import {
  Injectable,
  Logger,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { evaluateSubscriptionAccess, SUBSCRIPTION_INACTIVE } from "@schoolhub/shared";
import { PrismaService } from "../../prisma/prisma.service.js";
import { actorFromRequest, writeAudit } from "../audit/audit.js";
import { ALLOW_INACTIVE_SUBSCRIPTION } from "../decorators/allow-inactive-subscription.decorator.js";
import { assertPasswordChangeNotPending } from "./password-change.js";
import {
  assertTwoFactorEnabled,
  hasSchoolAdminRole,
  schoolAdminTwoFactorRequired,
} from "./two-factor.js";

/** A superAdmin entering a school is audited at most once per window, not per request. */
const ACCESS_AUDIT_WINDOW_MS = 15 * 60 * 1000;
const recentSuperAdminAccess = new Map<string, number>();

const INACTIVE_MESSAGES: Record<string, string> = {
  SUSPENDED: "This school's subscription is suspended. Please contact SchoolHub support.",
  CANCELLED: "This school's subscription has been cancelled. Please contact SchoolHub support.",
  EXPIRED: "This school's subscription has expired. Please renew to continue.",
};

function extractSubdomain(req: any): string | null {
  const customHeader = req.headers["x-school-subdomain"];
  if (typeof customHeader === "string" && customHeader.trim().length > 0) {
    return customHeader.trim().toLowerCase();
  }

  const rawHost = (req.headers["x-forwarded-host"] || req.headers["host"] || "") as string;
  const host = rawHost.split(":")[0]?.toLowerCase();
  if (!host) return null;

  // Check for localhost subdomain: e.g. achimota.localhost
  const localMatch = host.match(/^([a-z0-9-]+)\.localhost$/i);
  if (localMatch && localMatch[1]) {
    const sub = localMatch[1].toLowerCase();
    if (!["api", "admin", "www", "app", "demo", "staging"].includes(sub)) {
      return sub;
    }
  }

  // Check for root domain subdomain: e.g. achimota.schoolhub.gh or achimota.schoolhub.app
  const domainMatch = host.match(/^([a-z0-9-]+)\.schoolhub\.(gh|app|com)$/i);
  if (domainMatch && domainMatch[1]) {
    const sub = domainMatch[1].toLowerCase();
    if (!["api", "admin", "www", "app", "demo", "staging"].includes(sub)) {
      return sub;
    }
  }

  return null;
}

@Injectable()
export class SchoolTenantGuard implements CanActivate {
  private readonly logger = new Logger(SchoolTenantGuard.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const session = request.session;

    if (!session?.user) {
      throw new UnauthorizedException("Authentication required");
    }

    const user = session.user;
    assertDesktopSchoolRole(request, user.role);
    assertDesktopVersion(request);
    if (user.banned === true) {
      throw new ForbiddenException("This account has been suspended.");
    }
    assertPasswordChangeNotPending(user);
    const isSuperAdmin = user.role === "superAdmin";

    // Determine active organization / school ID
    const detectedSubdomain = extractSubdomain(request);
    let organizationId: string | undefined;

    if (detectedSubdomain) {
      const schoolBySubdomain = await this.prisma.client.school.findUnique({
        where: { subdomain: detectedSubdomain },
      });

      if (!schoolBySubdomain) {
        throw new NotFoundException(`School domain "${detectedSubdomain}" does not exist.`);
      }

      if (isSuperAdmin) {
        const supportAccessId = request.headers["x-platform-support-access"];
        if (typeof supportAccessId !== "string" || !supportAccessId) {
          throw new ForbiddenException("Start a school support-access session from the SuperAdmin portal before entering this school.");
        }
        const supportAccess = await this.prisma.client.platformSupportAccess.findFirst({
          where: {
            id: supportAccessId,
            superAdminId: user.id,
            schoolId: schoolBySubdomain.id,
            endedAt: null,
            expiresAt: { gt: new Date() },
            ticket: { schoolId: schoolBySubdomain.id, isInternal: false, status: { in: ["OPEN", "IN_PROGRESS"] } },
          },
          select: { id: true, reason: true, expiresAt: true, level: true, ticketId: true },
        });
        if (!supportAccess) {
          throw new ForbiddenException("This school support-access session has ended or expired. Start a new session from the SuperAdmin portal.");
        }
        if (supportAccess.level === "READ_ONLY" && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
          throw new ForbiddenException("This school authorized read-only support access.");
        }
        request.platformSupportAccess = supportAccess;
        request.schoolRole = "owner";
        organizationId = schoolBySubdomain.organizationId;
      } else {
        const member = await this.prisma.client.member.findUnique({
          where: {
            organizationId_userId: {
              organizationId: schoolBySubdomain.organizationId,
              userId: user.id,
            },
          },
        });

        if (!member) {
          throw new ForbiddenException(
            `Cross-school access blocked: You are not authorized to access ${schoolBySubdomain.name} (${detectedSubdomain}).`,
          );
        }

        organizationId = schoolBySubdomain.organizationId;
      }
    } else {
      if (isSuperAdmin) {
        throw new ForbiddenException("Platform support access must be opened for a specific school before entering its workspace.");
      }
      organizationId =
        session.session?.activeOrganizationId ??
        (request.headers["x-organization-id"] as string | undefined);
    }

    if (!organizationId) {
      throw new ForbiddenException(
        "No active school selected. Please set an active organization in your session.",
      );
    }

    const member = await this.prisma.client.member.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: user.id,
        },
      },
    });

    if (!member && !isSuperAdmin) {
      throw new ForbiddenException(
        "You are not a registered member of this school.",
      );
    }
    if (member?.banned && !isSuperAdmin) {
      throw new ForbiddenException(
        "Your membership in this school has been suspended.",
      );
    }
    if (!isSuperAdmin && member) {
      const schoolMembershipCount = await this.prisma.client.member.count({
        where: { userId: user.id },
      });
      if (schoolMembershipCount > 1) {
        throw new ForbiddenException(
          "This account is linked to more than one school. Use separate credentials for each school.",
        );
      }

      const availableRoles = new Set([member.role, ...member.roles]);
      const requestedRole = request.headers["x-school-role"];
      const activeRole =
        typeof requestedRole === "string" && requestedRole.length > 0
          ? requestedRole
          : member.role;
      if (!availableRoles.has(activeRole)) {
        throw new ForbiddenException(
          "The selected role is not assigned to your school account.",
        );
      }
      request.schoolRole = activeRole;

      // Judge by every role the account holds, not the one requested in the
      // header, so an admin cannot skip two-factor by asking to act as a teacher.
      if (schoolAdminTwoFactorRequired() && hasSchoolAdminRole(availableRoles)) {
        assertTwoFactorEnabled(user, "school-admin");
      }
    }

    // Load school details (plus the subscription fields used for access control)
    const schoolWithOrg = await this.prisma.client.school.findUnique({
      where: { organizationId },
      include: { organization: { select: { subscriptionStatus: true, expiresAt: true } } },
    });

    if (!schoolWithOrg) {
      throw new ForbiddenException("School not found for this organization.");
    }
    const { organization, ...school } = schoolWithOrg;

    const impersonatedBy = session.session?.impersonatedBy;
    if (impersonatedBy) {
      const impersonation = await this.prisma.client.userSupportImpersonation.findFirst({
        where: {
          actorId: impersonatedBy,
          targetUserId: user.id,
          schoolId: school.id,
          usedAt: { not: null },
          endedAt: null,
          expiresAt: { gt: new Date() },
          ticket: { isInternal: true, identityVerifiedAt: { not: null }, status: { in: ["OPEN", "IN_PROGRESS"] } },
        },
        select: { id: true, authSessionId: true },
      });
      if (!impersonation) {
        throw new ForbiddenException("This user support session has ended or expired. Return to the school administrator session.");
      }
      const sessionId = session.session?.id;
      if (impersonation.authSessionId && impersonation.authSessionId !== sessionId) {
        throw new ForbiddenException("This support authorization is linked to another session.");
      }
      if (!impersonation.authSessionId && sessionId) {
        await this.prisma.client.userSupportImpersonation.updateMany({
          where: { id: impersonation.id, authSessionId: null, endedAt: null },
          data: { authSessionId: sessionId },
        });
      }
    }

    if (isSuperAdmin) {
      this.auditSuperAdminAccess(request, user.id, school.id, request.platformSupportAccess);
    } else {
      const allowInactive = this.reflector.get<boolean>(
        ALLOW_INACTIVE_SUBSCRIPTION,
        context.getHandler(),
      );
      const access = evaluateSubscriptionAccess(
        organization.subscriptionStatus,
        organization.expiresAt,
      );
      if (!access.allowed && !allowInactive) {
        throw new ForbiddenException({
          message:
            INACTIVE_MESSAGES[access.reason] ??
            "This school's subscription is not active. Please contact SchoolHub support.",
          error: SUBSCRIPTION_INACTIVE,
          reason: access.reason,
        });
      }
    }

    if (isDesktopRequest(request)) {
      const subscription = await this.prisma.client.subscription.findUnique({
        where: { schoolId: school.id },
        select: { settings: true, plan: { select: { features: true } } },
      });
      if (!subscription || !desktopEntitled(subscription.plan?.features, subscription.settings)) {
        throw new ForbiddenException({ error: DESKTOP_ACCESS_DISABLED,
          message: "Desktop access is not enabled for this school. Contact your school administrator." });
      }
    }

    // Attach to request context
    request.school = school;
    request.membership = member;

    return true;
  }

  /** Records that a platform superAdmin entered a school's data (rate-limited per user and school). */
  private auditSuperAdminAccess(request: any, userId: string, schoolId: string, supportAccess?: { id: string; reason: string }) {
    const key = supportAccess ? `${userId}:${schoolId}:${supportAccess.id}` : `${userId}:${schoolId}`;
    const now = Date.now();
    const last = recentSuperAdminAccess.get(key);
    if (last && now - last < ACCESS_AUDIT_WINDOW_MS) return;
    recentSuperAdminAccess.set(key, now);
    if (recentSuperAdminAccess.size > 1000) {
      for (const [entry, at] of recentSuperAdminAccess) {
        if (now - at > ACCESS_AUDIT_WINDOW_MS) recentSuperAdminAccess.delete(entry);
      }
    }
    void writeAudit(this.prisma.client, actorFromRequest(request), {
      action: "SCHOOL_ACCESSED",
      entityType: "super-admin.school.access",
      entityId: schoolId,
      schoolId,
      newValues: {
        method: request.method,
        path: request.originalUrl?.split("?")[0] ?? request.path,
        ...(supportAccess ? { supportAccessId: supportAccess.id, reason: supportAccess.reason } : {}),
      },
    }).catch((error: Error) => {
      this.logger.error(`SuperAdmin access audit failed: ${error.message}`);
    });
  }
}
