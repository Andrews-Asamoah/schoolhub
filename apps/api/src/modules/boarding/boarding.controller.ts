import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import type { School } from "@prisma/client";
import {
  cancelExeatSchema, decideExeatSchema, dormitorySchema, endPlacementSchema, exeatRequestSchema, placementSchema, returnExeatSchema,
  rollCallSchema, rollCallSheetQuerySchema, signOutExeatSchema, updateDormitorySchema,
  type CancelExeatInput, type DecideExeatInput, type DormitoryInput, type EndPlacementInput, type ExeatRequestInput, type PlacementInput,
  type ReturnExeatInput, type RollCallInput, type RollCallSheetQuery, type SignOutExeatInput, type UpdateDormitoryInput,
} from "@schoolhub/shared";
import { z } from "zod";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import { CurrentSchoolRole } from "../../common/decorators/current-school-role.decorator.js";
import { CurrentUser, type AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { BoardingService, type BoardingActor } from "./boarding.service.js";

const residentsQuery = z.object({ dormitoryId: z.string().min(1).optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const exeatsQuery = z.object({
  status: z.enum(["REQUESTED", "APPROVED", "REJECTED", "SIGNED_OUT", "RETURNED", "CANCELLED"]).optional(),
  overdueOnly: z.enum(["true", "false"]).optional().transform((value) => value === "true"),
});

/**
 * Managers see everything. A teacher reaches only the dormitories they are warden of; the service
 * enforces that, since the role guard alone cannot know which dormitory a request touches.
 */
@Controller("boarding")
@UseGuards(SchoolTenantGuard, RolesGuard, ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: 60000 } })
@Roles("owner", "admin", "headteacher", "teacher")
export class BoardingController {
  constructor(private readonly service: BoardingService) {}

  private actor(user: AuthenticatedUser, role: string | undefined): BoardingActor {
    return { id: user.id, role };
  }

  @Get("overview")
  overview(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined) {
    return this.service.overview(school.id, this.actor(user, role));
  }

  @Get("dormitories")
  dormitories(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined) {
    return this.service.listDormitories(school.id, this.actor(user, role));
  }

  @Post("dormitories")
  createDormitory(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Body(new ZodValidationPipe(dormitorySchema)) body: DormitoryInput) {
    return this.service.createDormitory(school.id, this.actor(user, role), body);
  }

  @Patch("dormitories/:id")
  updateDormitory(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(updateDormitorySchema)) body: UpdateDormitoryInput) {
    return this.service.updateDormitory(school.id, this.actor(user, role), id, body);
  }

  @Get("residents")
  residents(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Query(new ZodValidationPipe(residentsQuery)) query: z.infer<typeof residentsQuery>) {
    return this.service.residents(school.id, this.actor(user, role), query);
  }

  @Get("students/:studentId/placements")
  history(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("studentId") studentId: string) {
    return this.service.history(school.id, this.actor(user, role), studentId);
  }

  @Post("placements")
  place(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Body(new ZodValidationPipe(placementSchema)) body: PlacementInput) {
    return this.service.place(school.id, this.actor(user, role), body);
  }

  @Post("placements/:id/end")
  endPlacement(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(endPlacementSchema)) body: EndPlacementInput) {
    return this.service.endPlacement(school.id, this.actor(user, role), id, body);
  }

  @Get("exeats")
  exeats(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Query(new ZodValidationPipe(exeatsQuery)) query: z.infer<typeof exeatsQuery>) {
    return this.service.listExeats(school.id, this.actor(user, role), query);
  }

  @Post("exeats")
  requestExeat(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Body(new ZodValidationPipe(exeatRequestSchema)) body: ExeatRequestInput) {
    return this.service.requestExeat(school.id, this.actor(user, role), body);
  }

  @Post("exeats/:id/decide")
  decide(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(decideExeatSchema)) body: DecideExeatInput) {
    return this.service.decide(school.id, this.actor(user, role), id, body);
  }

  @Post("exeats/:id/sign-out")
  signOut(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(signOutExeatSchema)) body: SignOutExeatInput) {
    return this.service.signOut(school.id, this.actor(user, role), id, body);
  }

  @Post("exeats/:id/return")
  markReturned(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(returnExeatSchema)) body: ReturnExeatInput) {
    return this.service.markReturned(school.id, this.actor(user, role), id, body);
  }

  @Post("exeats/:id/cancel")
  cancel(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(cancelExeatSchema)) body: CancelExeatInput) {
    return this.service.cancel(school.id, this.actor(user, role), id, body);
  }

  @Get("roll-calls/sheet")
  sheet(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Query(new ZodValidationPipe(rollCallSheetQuerySchema)) query: RollCallSheetQuery) {
    return this.service.rollCallSheet(school.id, this.actor(user, role), query);
  }

  @Post("roll-calls")
  saveRollCall(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Body(new ZodValidationPipe(rollCallSchema)) body: RollCallInput) {
    return this.service.saveRollCall(school.id, this.actor(user, role), body);
  }
}
