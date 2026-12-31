import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { TenantThrottlerGuard } from "./tenant-throttler.guard.js";

/** Imported after AuthModule, so this global guard sees the verified session. */
@Module({ providers: [{ provide: APP_GUARD, useClass: TenantThrottlerGuard }] })
export class RateLimitModule {}
