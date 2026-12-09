import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import type { School } from "@prisma/client";
import {
  closeSickbayVisitSchema, healthConditionSchema, healthProfileSchema, notifyGuardianSchema, sickbayMedicationSchema, sickbayVisitSchema,
  updateHealthConditionSchema, updateSickbayVisitSchema,
  type CloseSickbayVisitInput, type HealthConditionInput, type HealthProfileInput, type NotifyGuardianInput, type SickbayMedicationInput,
  type SickbayVisitInput, type UpdateHealthConditionInput, type UpdateSickbayVisitInput,
} from "@schoolhub/shared";
import { z } from "zod";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import { CurrentSchoolRole } from "../../common/decorators/current-school-role.decorator.js";
import { CurrentUser, type AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { HealthService, type HealthActor } from "./health.service.js";

const visitsQuery = z.object({
  status: z.enum(["OPEN", "CLOSED"]).optional(),
  studentId: z.string().min(1).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const alertsQuery = z.object({ classId: z.string().min(1).optional() });

/**
 * The role guard admits every role that can ever touch health data; the service then decides
 * what each may do (nurse writes, owner and headteacher read, teachers see flagged alerts only).
 * Admin, accountant, student and guardian are refused here.
 */
@Controller("pupil-health")
@UseGuards(SchoolTenantGuard, RolesGuard, ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: 60000 } })
@Roles("owner", "headteacher", "teacher", "staff")
export class PupilHealthController {
  constructor(private readonly service: HealthService) {}

  private actor(user: AuthenticatedUser, role: string | undefined): HealthActor {
    return { id: user.id, role };
  }

  @Get("overview")
  overview(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined) {
    return this.service.overview(school.id, this.actor(user, role));
  }

  @Get("alerts")
  alerts(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Query(new ZodValidationPipe(alertsQuery)) query: z.infer<typeof alertsQuery>) {
    return this.service.alerts(school.id, this.actor(user, role), query.classId);
  }

  @Get("students/:studentId")
  record(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("studentId") studentId: string) {
    return this.service.studentRecord(school.id, this.actor(user, role), studentId);
  }

  @Put("students/:studentId/profile")
  profile(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("studentId") studentId: string, @Body(new ZodValidationPipe(healthProfileSchema)) body: HealthProfileInput) {
    return this.service.upsertProfile(school.id, this.actor(user, role), studentId, body);
  }

  @Post("students/:studentId/conditions")
  addCondition(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("studentId") studentId: string, @Body(new ZodValidationPipe(healthConditionSchema)) body: HealthConditionInput) {
    return this.service.addCondition(school.id, this.actor(user, role), studentId, body);
  }

  @Patch("conditions/:id")
  updateCondition(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(updateHealthConditionSchema)) body: UpdateHealthConditionInput) {
    return this.service.updateCondition(school.id, this.actor(user, role), id, body);
  }

  @Get("visits")
  visits(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Query(new ZodValidationPipe(visitsQuery)) query: z.infer<typeof visitsQuery>) {
    return this.service.listVisits(school.id, this.actor(user, role), query);
  }

  @Post("visits")
  createVisit(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Body(new ZodValidationPipe(sickbayVisitSchema)) body: SickbayVisitInput) {
    return this.service.createVisit(school.id, this.actor(user, role), body);
  }

  @Patch("visits/:id")
  updateVisit(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(updateSickbayVisitSchema)) body: UpdateSickbayVisitInput) {
    return this.service.updateVisit(school.id, this.actor(user, role), id, body);
  }

  @Post("visits/:id/medications")
  addMedication(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(sickbayMedicationSchema)) body: SickbayMedicationInput) {
    return this.service.addMedication(school.id, this.actor(user, role), id, body);
  }

  @Post("visits/:id/notify-guardian")
  notifyGuardian(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(notifyGuardianSchema)) body: NotifyGuardianInput) {
    return this.service.notifyGuardian(school.id, this.actor(user, role), id, body);
  }

  @Post("visits/:id/close")
  close(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(closeSickbayVisitSchema)) body: CloseSickbayVisitInput) {
    return this.service.closeVisit(school.id, this.actor(user, role), id, body);
  }
}
