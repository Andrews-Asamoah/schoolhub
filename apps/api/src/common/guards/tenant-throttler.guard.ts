import { type ExecutionContext, Injectable } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";

/** Guards listed on a route that already enforce throttling themselves. */
const GUARDS_METADATA = "__guards__";

function declaresThrottlerGuard(target: unknown): boolean {
  if (!target) return false;
  const guards = Reflect.getMetadata(GUARDS_METADATA, target as object) as unknown[] | undefined;
  return Boolean(guards?.some((guard) => typeof guard === "function" && (guard === ThrottlerGuard || guard.prototype instanceof ThrottlerGuard)));
}

/**
 * Applied before route-level tenant/session guards. Authorization and tenant
 * headers are client-controlled, so the global bucket uses only the client
 * network address.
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
    return `ip-${req.ip ?? "unknown"}`;
  }
}
