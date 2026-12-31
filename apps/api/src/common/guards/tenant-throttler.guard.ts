import { type ExecutionContext, Injectable } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";

/** Guards listed on a route that already enforce throttling themselves. */
const GUARDS_METADATA = "__guards__";

function declaresThrottlerGuard(target: unknown): boolean {
  if (!target) return false;
  const guards = Reflect.getMetadata(GUARDS_METADATA, target as object) as unknown[] | undefined;
  return Boolean(guards?.some((guard) => typeof guard === "function" && (guard === ThrottlerGuard || guard.prototype instanceof ThrottlerGuard)));
}

/** Per address and route, whatever headers are sent. High because a whole school shares one address. */
export const IP_CEILING_PER_MINUTE = 1200;

/**
 * Runs before authentication, so nothing the caller sends can be trusted yet: the only key is the
 * client address.
 */
@Injectable()
export class IpCeilingGuard extends ThrottlerGuard {
  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    if (declaresThrottlerGuard(context.getHandler()) || declaresThrottlerGuard(context.getClass())) return true;
    return super.shouldSkip(context);
  }

  protected override handleRequest(props: Parameters<ThrottlerGuard["handleRequest"]>[0]): Promise<boolean> {
    return super.handleRequest({ ...props, limit: IP_CEILING_PER_MINUTE });
  }

  protected override async getTracker(req: Record<string, any>): Promise<string> {
    return `ceiling-${req.ip ?? "unknown"}`;
  }
}

/**
 * Applied to every route after authentication. The bucket is the verified user, or the client
 * address for anonymous callers. Keying by user matters because a whole school often shares one
 * public IP, so an IP-only limit would lock out every pupil and teacher at once.
 *
 * Controllers that already declare their own ThrottlerGuard keep their stricter rules and are
 * skipped here, so a request is never counted twice.
 */
@Injectable()
export class TenantThrottlerGuard extends ThrottlerGuard {
  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    if (declaresThrottlerGuard(context.getHandler()) || declaresThrottlerGuard(context.getClass())) return true;
    return super.shouldSkip(context);
  }

  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const userId: unknown = req.session?.user?.id;
    return typeof userId === "string" ? `u-${userId}` : `ip-${req.ip ?? "unknown"}`;
  }
}
