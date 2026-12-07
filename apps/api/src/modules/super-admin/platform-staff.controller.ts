import { Body, Controller, Get, Header, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { z } from "zod";
import { AuditActorParam } from "../../common/audit/audit-actor.decorator.js";
import type { AuditActor } from "../../common/audit/audit.js";
import { PlatformStaffGuard } from "../../common/guards/platform-staff.guard.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { PlatformTeamService } from "./platform-team.service.js";
import { SuperAdminService } from "./super-admin.service.js";

@Controller("platform-staff")
@UseGuards(ThrottlerGuard, PlatformStaffGuard)
export class PlatformStaffController {
  constructor(private readonly team: PlatformTeamService, private readonly superAdmin: SuperAdminService) {}

  @Get("schools")
  @Header("Cache-Control", "no-store")
  list(@AuditActorParam() actor: AuditActor) {
    return this.team.assignedSchools(actor.id);
  }

  @Get("support-tickets")
  @Header("Cache-Control", "no-store")
  listAuthorizedSupportTickets(@AuditActorParam() actor: AuditActor) {
    return this.team.assignedSupportTickets(actor.id);
  }

  @Post("support-access")
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Header("Cache-Control", "no-store")
  startSupportAccess(
    @Body(new ZodValidationPipe(z.object({ ticketId: z.string().min(1), level: z.enum(["READ_ONLY", "MANAGE"]), reason: z.string().trim().min(10).max(500) })))
    body: { ticketId: string; level: "READ_ONLY" | "MANAGE"; reason: string },
    @AuditActorParam() actor: AuditActor,
  ) {
    return this.superAdmin.startSchoolSupportAccess(body.ticketId, body.level, body.reason, actor);
  }

  @Post("support-access/:id/end")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header("Cache-Control", "no-store")
  endSupportAccess(@Param("id") id: string, @AuditActorParam() actor: AuditActor) {
    return this.superAdmin.endSchoolSupportAccess(id, actor);
  }

  @Patch("schools/:id/desktop-access")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async setDesktopAccess(@Param("id") id: string,
    @Body(new ZodValidationPipe(z.object({ enabled: z.boolean().nullable() }))) body: { enabled: boolean | null },
    @AuditActorParam() actor: AuditActor) {
    await this.team.setDesktopAccess(id, body.enabled, actor);
    return { success: true };
  }
}
