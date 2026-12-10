import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import type { School } from "@prisma/client";
import {
  createPromotionRuleSetSchema, promotionDryRunSchema, updatePromotionRuleSetSchema,
  type CreatePromotionRuleSetInput, type PromotionDryRunInput, type UpdatePromotionRuleSetInput,
} from "@schoolhub/shared";
import { z } from "zod";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import { CurrentUser, type AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { MAX_RUN_PAGE, PromotionRulesService } from "./promotion-rules.service.js";

const runsQuery = z.object({ ruleSetId: z.string().min(1).optional() });
const runPageQuery = z.object({
  outcome: z.enum(["PROMOTE", "GRADUATE", "REPEAT", "REVIEW"]).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_RUN_PAGE).optional(),
});

@Controller("academics/promotion-rules")
@UseGuards(SchoolTenantGuard, RolesGuard, ThrottlerGuard)
@Throttle({ default: { limit: 30, ttl: 60000 } })
@Roles("owner", "admin", "headteacher")
export class PromotionRulesController {
  constructor(private readonly service: PromotionRulesService) {}

  @Get("options")
  options(@CurrentSchool() school: School) {
    return this.service.options(school.id);
  }

  @Get()
  list(@CurrentSchool() school: School) {
    return this.service.list(school.id);
  }

  @Get("runs")
  runs(@CurrentSchool() school: School, @Query(new ZodValidationPipe(runsQuery)) query: z.infer<typeof runsQuery>) {
    return this.service.listRuns(school.id, query.ruleSetId);
  }

  @Get("runs/:runId")
  run(@CurrentSchool() school: School, @Param("runId") runId: string, @Query(new ZodValidationPipe(runPageQuery)) query: z.infer<typeof runPageQuery>) {
    return this.service.getRun(school.id, runId, query);
  }

  @Get("runs/:runId/rollover-draft")
  rolloverDraft(@CurrentSchool() school: School, @Param("runId") runId: string) {
    return this.service.rolloverDraft(school.id, runId);
  }

  @Get(":id")
  get(@CurrentSchool() school: School, @Param("id") id: string) {
    return this.service.get(school.id, id);
  }

  @Post()
  create(
    @CurrentSchool() school: School, @CurrentUser() actor: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPromotionRuleSetSchema)) body: CreatePromotionRuleSetInput,
  ) {
    return this.service.create(school.id, actor.id, body);
  }

  @Patch(":id")
  update(
    @CurrentSchool() school: School, @CurrentUser() actor: AuthenticatedUser, @Param("id") id: string,
    @Body(new ZodValidationPipe(updatePromotionRuleSetSchema)) body: UpdatePromotionRuleSetInput,
  ) {
    return this.service.update(school.id, actor.id, id, body);
  }

  @Delete(":id")
  remove(@CurrentSchool() school: School, @CurrentUser() actor: AuthenticatedUser, @Param("id") id: string) {
    return this.service.remove(school.id, actor.id, id);
  }

  /** Adopting or retiring the rules that drive promotions is an approval-level act. */
  @Post(":id/activate")
  @Roles("owner", "headteacher")
  activate(@CurrentSchool() school: School, @CurrentUser() actor: AuthenticatedUser, @Param("id") id: string) {
    return this.service.activate(school.id, actor.id, id);
  }

  @Post(":id/retire")
  @Roles("owner", "headteacher")
  retire(@CurrentSchool() school: School, @CurrentUser() actor: AuthenticatedUser, @Param("id") id: string) {
    return this.service.retire(school.id, actor.id, id);
  }

  @Post(":id/dry-run")
  dryRun(
    @CurrentSchool() school: School, @CurrentUser() actor: AuthenticatedUser, @Param("id") id: string,
    @Body(new ZodValidationPipe(promotionDryRunSchema)) body: PromotionDryRunInput,
  ) {
    return this.service.dryRun(school.id, actor.id, id, body);
  }
}
