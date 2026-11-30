import {
  Body,
  BadRequestException,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  createSupportTicketSchema,
  supportTicketReplySchema,
  updateSupportTicketSchema,
  supportTicketListQuerySchema,
  type CreateSupportTicketInput,
  type SupportTicketReplyInput,
  type SupportTicketListQuery,
  type UpdateSupportTicketInput,
  createSchoolSupportCaseSchema,
} from "@schoolhub/shared";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import {
  CurrentUser,
  type AuthenticatedUser,
} from "../../common/decorators/current-user.decorator.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { AllowInactiveSubscription } from "../../common/decorators/allow-inactive-subscription.decorator.js";
import { SuperAdminGuard } from "../../common/guards/super-admin.guard.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import type { School } from "@prisma/client";
import { SupportService } from "./support.service.js";
import { AuditActorParam } from "../../common/audit/audit-actor.decorator.js";
import type { AuditActor } from "../../common/audit/audit.js";
import { CurrentSchoolRole } from "../../common/decorators/current-school-role.decorator.js";
import { z } from "zod";

const SCHOOL_SUPPORT_ROLES = ["owner", "admin", "headteacher", "teacher", "accountant", "staff", "student", "guardian"] as const;
const SCHOOL_ADMIN_ROLES = ["owner", "admin", "headteacher"] as const;
const SCHOOL_ESCALATION_ROLES = ["owner", "admin", "headteacher", "accountant"] as const;

@Controller("support")
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get("school-users")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin", "headteacher")
  listSchoolUsers(
    @CurrentSchool() school: School,
    @Query("q") q = "",
  ) {
    return this.supportService.listSchoolUsers(school.id, school.organizationId, q.trim().slice(0, 100));
  }

  @Get("school-cases")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin", "headteacher")
  listSchoolCases(
    @CurrentSchool() school: School,
    @Query(new ZodValidationPipe(supportTicketListQuerySchema)) query: SupportTicketListQuery,
  ) {
    return this.supportService.listSchoolCases(school.id, query);
  }

  @Post("school-cases")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin", "headteacher")
  createSchoolCase(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSchoolSupportCaseSchema)) body: import("@schoolhub/shared").CreateSchoolSupportCaseInput,
    @AuditActorParam() actor: AuditActor,
  ) {
    if (user.id !== actor.id) throw new BadRequestException("Support cases cannot be created while impersonating another user.");
    return this.supportService.createSchoolCase(school.id, school.organizationId, actor, body);
  }

  @Get("school-cases/:ticketId")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin", "headteacher")
  getSchoolCase(@CurrentSchool() school: School, @Param("ticketId") ticketId: string) {
    return this.supportService.getSchoolCase(school.id, ticketId);
  }

  @Post("school-cases/:ticketId/replies")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin", "headteacher")
  replyToSchoolCase(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @Param("ticketId") ticketId: string,
    @Body(new ZodValidationPipe(supportTicketReplySchema)) body: SupportTicketReplyInput,
  ) {
    return this.supportService.replyToSchoolCase(school.id, ticketId, user.id, body.message);
  }

  @Patch("school-cases/:ticketId/status")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin", "headteacher")
  updateSchoolCase(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @Param("ticketId") ticketId: string,
    @Body(new ZodValidationPipe(z.object({ status: z.enum(["IN_PROGRESS", "RESOLVED", "CLOSED"]) }))) body: { status: "IN_PROGRESS" | "RESOLVED" | "CLOSED" },
  ) {
    return this.supportService.updateSchoolCase(school.id, ticketId, user.id, body.status);
  }

  @Post("school-cases/:ticketId/impersonation")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin")
  authorizeUserImpersonation(
    @CurrentSchool() school: School,
    @Param("ticketId") ticketId: string,
    @Body(new ZodValidationPipe(z.object({ reason: z.string().trim().min(10).max(500) }))) body: { reason: string },
    @AuditActorParam() actor: AuditActor,
  ) {
    return this.supportService.createUserImpersonationAuthorization(school.id, actor, ticketId, body.reason);
  }

  @Post("school-user-impersonations/:id/end")
  @UseGuards(SchoolTenantGuard)
  @AllowInactiveSubscription()
  endUserImpersonation(
    @CurrentSchool() school: School,
    @Param("id") id: string,
    @AuditActorParam() actor: AuditActor,
  ) {
    return this.supportService.endUserImpersonation(school.id, actor, id);
  }

  @Post("school-cases/:ticketId/reset-login")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin")
  resetCaseLogin(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentSchoolRole() role: string | undefined,
    @Param("ticketId") ticketId: string,
  ) {
    return this.supportService.issueCasePasswordReset(school, { id: user.id, schoolRole: role }, ticketId);
  }

  @Post("school-cases/:ticketId/escalate")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin", "headteacher", "accountant")
  escalateSchoolCase(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @Param("ticketId") ticketId: string,
    @Body(new ZodValidationPipe(z.object({ requestedAccessLevel: z.enum(["READ_ONLY", "MANAGE"]).nullable().optional() }))) body: { requestedAccessLevel?: "READ_ONLY" | "MANAGE" | null },
    @AuditActorParam() actor: AuditActor,
  ) {
    if (user.id !== actor.id) throw new BadRequestException("Support requests cannot be escalated while impersonating another user.");
    return this.supportService.escalateSchoolCase(school, ticketId, actor, body.requestedAccessLevel ?? null);
  }

  @Get("tickets")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles(...SCHOOL_SUPPORT_ROLES)
  listSchoolTickets(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentSchoolRole() role: string | undefined,
    @Query(new ZodValidationPipe(supportTicketListQuerySchema)) query: SupportTicketListQuery,
  ) {
    if (!SCHOOL_ESCALATION_ROLES.includes(role as typeof SCHOOL_ESCALATION_ROLES[number])) {
      return this.supportService.listSchoolRequests(school.id, user.id, query);
    }
    return this.supportService.listSchoolTickets(school.id, user.id, true, query);
  }

  @Post("tickets")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles(...SCHOOL_ESCALATION_ROLES)
  createSchoolTicket(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentSchoolRole() role: string | undefined,
    @Body(new ZodValidationPipe(createSupportTicketSchema))
    input: CreateSupportTicketInput,
  ) {
    const canEscalate = SCHOOL_ESCALATION_ROLES.includes(role as typeof SCHOOL_ESCALATION_ROLES[number]);
    if (!canEscalate) throw new BadRequestException("Contact your school administrator for support. They can escalate issues to SchoolHub.");
    const canRequestSchoolAccess = SCHOOL_ADMIN_ROLES.includes(role as typeof SCHOOL_ADMIN_ROLES[number]);
    if (!canRequestSchoolAccess && input.requestedAccessLevel) {
      throw new BadRequestException("Only school administrators can request school-portal access.");
    }
    return this.supportService.createTicket(school.id, user.id, input, canRequestSchoolAccess);
  }

  @Get("tickets/:ticketId")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles(...SCHOOL_SUPPORT_ROLES)
  getSchoolTicket(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentSchoolRole() role: string | undefined,
    @Param("ticketId") ticketId: string,
  ) {
    if (!SCHOOL_ESCALATION_ROLES.includes(role as typeof SCHOOL_ESCALATION_ROLES[number])) {
      return this.supportService.getSchoolRequest(school.id, ticketId, user.id);
    }
    return this.supportService.getSchoolTicket(school.id, ticketId, user.id, true);
  }

  @Post("tickets/:ticketId/replies")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles(...SCHOOL_SUPPORT_ROLES)
  replyToSchoolTicket(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentSchoolRole() role: string | undefined,
    @Param("ticketId") ticketId: string,
    @Body(new ZodValidationPipe(supportTicketReplySchema))
    input: SupportTicketReplyInput,
  ) {
    if (!SCHOOL_ESCALATION_ROLES.includes(role as typeof SCHOOL_ESCALATION_ROLES[number])) {
      return this.supportService.replyToSchoolRequest(school.id, ticketId, user.id, input);
    }
    return this.supportService.replyToSchoolTicket(
      school.id,
      ticketId,
      user.id,
      input,
      SCHOOL_ADMIN_ROLES.includes(role as typeof SCHOOL_ADMIN_ROLES[number]),
    );
  }

  @Post("school-requests")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("teacher", "staff", "student", "guardian")
  createSchoolRequest(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSupportTicketSchema)) input: CreateSupportTicketInput,
  ) {
    return this.supportService.createSchoolRequest(school.id, user.id, input);
  }

  @Patch("tickets/:ticketId/status")
  @UseGuards(SchoolTenantGuard, RolesGuard)
  @AllowInactiveSubscription()
  @Roles("owner", "admin", "headteacher")
  updateSchoolTicket(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @Param("ticketId") ticketId: string,
    @Body(new ZodValidationPipe(updateSupportTicketSchema))
    input: UpdateSupportTicketInput,
  ) {
    return this.supportService.updateSchoolTicket(
      school.id,
      ticketId,
      user.id,
      input,
    );
  }

  @Get("platform/tickets")
  @UseGuards(SuperAdminGuard)
  listPlatformTickets(
    @Query(new ZodValidationPipe(supportTicketListQuerySchema)) query: SupportTicketListQuery,
  ) {
    return this.supportService.listPlatformTickets(query);
  }

  @Get("platform/tickets/:ticketId")
  @UseGuards(SuperAdminGuard)
  getPlatformTicket(@Param("ticketId") ticketId: string) {
    return this.supportService.getPlatformTicket(ticketId);
  }

  @Post("platform/tickets/:ticketId/replies")
  @UseGuards(SuperAdminGuard)
  replyToPlatformTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param("ticketId") ticketId: string,
    @Body(new ZodValidationPipe(supportTicketReplySchema))
    input: SupportTicketReplyInput,
  ) {
    return this.supportService.replyToPlatformTicket(
      ticketId,
      user.id,
      input,
    );
  }

  @Patch("platform/tickets/:ticketId/status")
  @UseGuards(SuperAdminGuard)
  updatePlatformTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param("ticketId") ticketId: string,
    @Body(new ZodValidationPipe(updateSupportTicketSchema))
    input: UpdateSupportTicketInput,
  ) {
    return this.supportService.updatePlatformTicket(
      ticketId,
      user.id,
      input,
    );
  }
}
