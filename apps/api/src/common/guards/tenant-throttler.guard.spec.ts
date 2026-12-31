import "reflect-metadata";
import { Controller, Get, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import { describe, expect, it } from "vitest";
import { TenantThrottlerGuard } from "./tenant-throttler.guard.js";

@Controller("own")
@UseGuards(ThrottlerGuard)
class OwnGuardController {
  @Get() ok(this: void) { return "ok"; }
}

describe("TenantThrottlerGuard tracker", () => {
  const guard = Object.create(TenantThrottlerGuard.prototype) as unknown as {
    getTracker(req: Record<string, unknown>): Promise<string>;
  };

  it("separates verified users who share one school IP", async () => {
    const a = await guard.getTracker({ ip: "1.1.1.1", headers: {}, session: { user: { id: "aaa" } } });
    const b = await guard.getTracker({ ip: "1.1.1.1", headers: {}, session: { user: { id: "bbb" } } });
    expect(a).not.toBe(b);
  });

  it("ignores unverified headers, so rotating them cannot buy a new bucket", async () => {
    const a = await guard.getTracker({ ip: "2.2.2.2", headers: { "x-school-subdomain": "a", authorization: "Bearer one" } });
    const b = await guard.getTracker({ ip: "2.2.2.2", headers: { "x-school-subdomain": "b", cookie: "better-auth.session_token=two" } });
    expect(a).toBe("ip-2.2.2.2");
    expect(b).toBe(a);
  });
});

describe("TenantThrottlerGuard skip rule", () => {
  it("skips controllers that declare their own ThrottlerGuard", async () => {
    const guard = Object.create(TenantThrottlerGuard.prototype) as unknown as {
      shouldSkip(ctx: unknown): Promise<boolean>;
    };
    const ctx = (cls: new () => unknown, handler: () => unknown) => ({
      getClass: () => cls, getHandler: () => handler,
      getType: () => "http", switchToHttp: () => ({ getRequest: () => ({}) }),
    });
    expect(await guard.shouldSkip(ctx(OwnGuardController, OwnGuardController.prototype.ok))).toBe(true);
  });
});
