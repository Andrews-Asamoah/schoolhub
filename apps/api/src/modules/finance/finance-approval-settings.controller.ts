import { Body, Controller, Get, Param, Put, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import type { School } from "@prisma/client";
import { z } from "zod";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import { CurrentUser, type AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { CurrentSchoolRole } from "../../common/decorators/current-school-role.decorator.js";
import { AuditActorParam } from "../../common/audit/audit-actor.decorator.js";
import type { AuditActor } from "../../common/audit/audit.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { FINANCE_APPROVAL_SETTINGS_READ_ROLES, FINANCE_APPROVAL_SETTINGS_WRITE_ROLES } from "./finance.permissions.js";
import { FINANCE_APPROVAL_CONTROLS, approvalSettingInputSchema, payrollRunApprovalSettingInputSchema, type ApprovalSettingInput } from "./finance-approval-settings.js";
import { FinanceApprovalSettingsService } from "./finance-approval-settings.service.js";
import { FinanceStepUpService, type StepUpProof } from "./finance-step-up.service.js";

const controlSchema = z.enum(FINANCE_APPROVAL_CONTROLS);

@Controller("finance/approval-settings")
@UseGuards(SchoolTenantGuard, RolesGuard)
export class FinanceApprovalSettingsController {
  constructor(
    private readonly settings: FinanceApprovalSettingsService,
    private readonly stepUp: FinanceStepUpService,
  ) {}

  @Get() @Roles(...FINANCE_APPROVAL_SETTINGS_READ_ROLES)
  list(@CurrentSchool() school: School) {
    return this.settings.list(school.id);
  }

  @Put(":control") @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Roles(...FINANCE_APPROVAL_SETTINGS_WRITE_ROLES)
  async update(
    @CurrentSchool() school: School,
    @CurrentUser() user: AuthenticatedUser,
    @CurrentSchoolRole() role: string | undefined,
    @AuditActorParam() actor: AuditActor,
    @Param("control", new ZodValidationPipe(controlSchema)) control: z.infer<typeof controlSchema>,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    const schema = control === "PAYROLL_RUN" ? payrollRunApprovalSettingInputSchema : approvalSettingInputSchema;
    const input = new ZodValidationPipe(schema).transform(body) as ApprovalSettingInput & StepUpProof;
    if (control === "PAYROLL_RUN" && !input.required) {
      await this.stepUp.verify(user.id, request.headers, input);
    }
    return this.settings.update(school.id, actor, role, user.role === "superAdmin", control, input);
  }
}
