import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PLATFORM_STAFF_ROLE } from "@schoolhub/shared";
import { ROLES_KEY } from "../decorators/roles.decorator.js";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.session?.user;
    const membership = request.membership;

    if (!user) {
      throw new ForbiddenException("Access denied: Unauthenticated user");
    }

    // Platform support access is tenant-bound and its authorization scope
    // follows the school-approved ticket level. Reads remain available in
    // read-only sessions; all mutating school endpoints require MANAGE.
    if (user.role === "superAdmin") {
      if (request.school) {
        const access = request.platformSupportAccess as { level?: string } | undefined;
        if (!access) throw new ForbiddenException("A school-authorized support session is required.");
        if (access.level === "READ_ONLY" && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
          throw new ForbiddenException("This school authorized read-only support access.");
        }
      }
      return true;
    }

    if (user.role === PLATFORM_STAFF_ROLE && request.platformSupportAccess) {
      const access = request.platformSupportAccess as { level?: string };
      if (access.level === "READ_ONLY" && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
        throw new ForbiddenException("This school authorized read-only support access.");
      }
    }

    if (!membership) {
      throw new ForbiddenException("Access denied: No active school membership");
    }

    const activeRole = request.schoolRole ?? membership.role;
    const effectiveRoles =
      activeRole === "headteacher" ? [activeRole, "admin"] : [activeRole];
    const hasRole = requiredRoles.some((role) => effectiveRoles.includes(role));
    if (!hasRole) {
      throw new ForbiddenException(
        `Insufficient permissions. Required roles: [${requiredRoles.join(", ")}]. Current role: ${activeRole}`,
      );
    }

    return true;
  }
}
