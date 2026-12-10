import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import type { School } from "@prisma/client";
import {
  examScheduleSchema, examSessionSchema, invigilatorRosterSchema, updateExamScheduleSchema, updateExamSessionSchema,
  type ExamScheduleInput, type ExamSessionInput, type InvigilatorRosterInput, type UpdateExamScheduleInput, type UpdateExamSessionInput,
} from "@schoolhub/shared";
import { z } from "zod";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import { CurrentSchoolRole } from "../../common/decorators/current-school-role.decorator.js";
import { CurrentUser, type AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { ExamTimetableService, type ExamActor } from "./exams.service.js";

const listQuery = z.object({ status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional() });
const publishedQuery = z.object({ classId: z.string().min(1).optional() });

/**
 * Building and publishing a timetable is for school managers. Teachers see their own invigilation
 * duties and the published timetable; pupils see only their own class's papers.
 */
@Controller("exam-timetable")
@UseGuards(SchoolTenantGuard, RolesGuard, ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: 60000 } })
@Roles("owner", "admin", "headteacher")
export class ExamTimetableController {
  constructor(private readonly service: ExamTimetableService) {}

  private actor(user: AuthenticatedUser, role: string | undefined): ExamActor {
    return { id: user.id, role };
  }

  @Get("my-duties")
  @Roles("teacher")
  myDuties(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined) {
    return this.service.myDuties(school.id, this.actor(user, role));
  }

  @Get("published")
  @Roles("owner", "admin", "headteacher", "teacher", "student")
  published(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Query(new ZodValidationPipe(publishedQuery)) query: z.infer<typeof publishedQuery>) {
    return this.service.publishedTimetable(school.id, this.actor(user, role), query.classId);
  }

  @Get("options")
  options(@CurrentSchool() school: School) {
    return this.service.options(school.id);
  }

  @Get("schedules")
  schedules(@CurrentSchool() school: School, @Query(new ZodValidationPipe(listQuery)) query: z.infer<typeof listQuery>) {
    return this.service.listSchedules(school.id, query);
  }

  @Post("schedules")
  createSchedule(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Body(new ZodValidationPipe(examScheduleSchema)) body: ExamScheduleInput) {
    return this.service.createSchedule(school.id, this.actor(user, role), body);
  }

  @Get("schedules/:id")
  schedule(@CurrentSchool() school: School, @Param("id") id: string) {
    return this.service.getSchedule(school.id, id);
  }

  @Get("schedules/:id/validation")
  validation(@CurrentSchool() school: School, @Param("id") id: string) {
    return this.service.validate(school.id, id);
  }

  @Patch("schedules/:id")
  updateSchedule(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(updateExamScheduleSchema)) body: UpdateExamScheduleInput) {
    return this.service.updateSchedule(school.id, this.actor(user, role), id, body);
  }

  @Delete("schedules/:id")
  deleteSchedule(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string) {
    return this.service.deleteSchedule(school.id, this.actor(user, role), id);
  }

  @Post("schedules/:id/publish")
  publish(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string) {
    return this.service.publish(school.id, this.actor(user, role), id);
  }

  @Post("schedules/:id/unpublish")
  unpublish(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string) {
    return this.service.unpublish(school.id, this.actor(user, role), id);
  }

  @Post("schedules/:id/archive")
  archive(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string) {
    return this.service.archive(school.id, this.actor(user, role), id);
  }

  @Post("schedules/:id/sessions")
  createSession(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(examSessionSchema)) body: ExamSessionInput) {
    return this.service.createSession(school.id, this.actor(user, role), id, body);
  }

  @Patch("sessions/:id")
  updateSession(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(updateExamSessionSchema)) body: UpdateExamSessionInput) {
    return this.service.updateSession(school.id, this.actor(user, role), id, body);
  }

  @Delete("sessions/:id")
  deleteSession(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string) {
    return this.service.deleteSession(school.id, this.actor(user, role), id);
  }

  @Put("sessions/:id/invigilators")
  setInvigilators(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined, @Param("id") id: string, @Body(new ZodValidationPipe(invigilatorRosterSchema)) body: InvigilatorRosterInput) {
    return this.service.setInvigilators(school.id, this.actor(user, role), id, body);
  }
}
