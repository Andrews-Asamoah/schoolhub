import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, UseGuards, UseInterceptors } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { FINANCE_PAYROLL_EXPORT_ROLES, FINANCE_READ_ROLES, FINANCE_WRITE_ROLES, FINANCE_APPROVAL_ACTION_ROLES, canExportFinancePayroll } from "./finance.permissions.js";
import { FinanceAuditInterceptor, FinanceSelfAudited } from "./finance-audit.interceptor.js";
import { FinanceWriteRateLimitGuard, SuperAdminReasonGuard } from "./finance-safeguards.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import { CurrentSchoolRole } from "../../common/decorators/current-school-role.decorator.js";
import { CurrentUser, type AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import type { School } from "@prisma/client";
import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schemeSchema = z.object({ name: z.string().trim().min(2).max(120), valueType: z.enum(["PERCENTAGE", "FIXED"]), value: z.number().positive().max(100000000) });
const addSchema = z.object({ studentIds: z.array(z.string().min(1)).min(1).max(100), startDate: date, endDate: date.optional() });
const valueSchema = z.object({ value: z.number().positive().max(100000000) });
const endSchema = z.object({ endDate: date });
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

@Controller("finance/scholarship-schemes")
@UseGuards(SchoolTenantGuard, RolesGuard, SuperAdminReasonGuard, FinanceWriteRateLimitGuard)
@UseInterceptors(FinanceAuditInterceptor)
export class ScholarshipSchemesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles(...FINANCE_READ_ROLES)
  list(@CurrentSchool() school: School) {
    return this.prisma.client.scholarshipScheme.findMany({
      where: { schoolId: school.id }, orderBy: { name: "asc" },
      include: { awards: { where: { isActive: true }, orderBy: { startDate: "desc" },
        select: { id: true, studentId: true, startDate: true, endDate: true,
          student: { select: { admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } } } } } },
    });
  }

  @Post()
  @Roles(...FINANCE_WRITE_ROLES)
  async create(@CurrentSchool() school: School, @Body(new ZodValidationPipe(schemeSchema)) body: z.infer<typeof schemeSchema>) {
    if (body.valueType === "PERCENTAGE" && body.value > 100) throw new BadRequestException("A percentage cannot exceed 100.");
    const duplicate = await this.prisma.client.scholarshipScheme.findFirst({ where: { schoolId: school.id, name: { equals: body.name, mode: "insensitive" } } });
    if (duplicate) throw new ConflictException("A scholarship with that name already exists.");
    return this.prisma.client.$transaction(async tx => {
      const scheme = await tx.scholarshipScheme.create({ data: { ...body, schoolId: school.id } });
      // Adopt earlier one-off awards that are clearly this scholarship: same name, type and value.
      await tx.studentScholarship.updateMany({
        where: { schoolId: school.id, schemeId: null, name: { equals: body.name, mode: "insensitive" }, valueType: body.valueType, value: body.value },
        data: { schemeId: scheme.id } });
      return scheme;
    });
  }

  @Post(":id/students")
  @Roles(...FINANCE_WRITE_ROLES)
  add(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @Param("id") id: string,
    @Body(new ZodValidationPipe(addSchema)) body: z.infer<typeof addSchema>) {
    if (body.endDate && body.endDate < body.startDate) throw new BadRequestException("The leaving date must be on or after the start date.");
    const ids = [...new Set(body.studentIds)];
    return this.prisma.client.$transaction(async tx => {
      const scheme = await tx.scholarshipScheme.findFirst({ where: { id, schoolId: school.id } });
      if (!scheme) throw new NotFoundException("Scholarship not found.");
      const found = await tx.student.count({ where: { id: { in: ids }, schoolId: school.id, deletedAt: null, status: "ACTIVE" } });
      if (found !== ids.length) throw new NotFoundException("One or more students are no longer available.");
      const clash = await tx.studentScholarship.count({ where: { schemeId: id, studentId: { in: ids }, isActive: true,
        OR: [{ endDate: null }, { endDate: { gte: day(body.startDate) } }] } });
      if (clash) throw new ConflictException("A selected student already has this scholarship for that date.");
      return tx.studentScholarship.createMany({ data: ids.map(studentId => ({
        schoolId: school.id, studentId, schemeId: id, createdById: user.id, name: scheme.name, valueType: scheme.valueType, value: scheme.value,
        startDate: day(body.startDate), endDate: body.endDate ? day(body.endDate) : null })) });
    }, { isolationLevel: "Serializable" });
  }

  /** Changes the value for this scholarship and its current students. Bills already generated are not touched. */
  @Patch(":id")
  @Roles(...FINANCE_WRITE_ROLES)
  async update(@CurrentSchool() school: School, @Param("id") id: string, @Body(new ZodValidationPipe(valueSchema)) body: z.infer<typeof valueSchema>) {
    const scheme = await this.prisma.client.scholarshipScheme.findFirst({ where: { id, schoolId: school.id } });
    if (!scheme) throw new NotFoundException("Scholarship not found.");
    if (scheme.valueType === "PERCENTAGE" && body.value > 100) throw new BadRequestException("A percentage cannot exceed 100.");
    await this.prisma.client.$transaction([
      this.prisma.client.scholarshipScheme.update({ where: { id }, data: { value: body.value } }),
      this.prisma.client.studentScholarship.updateMany({
        where: { schemeId: id, OR: [{ endDate: null }, { endDate: { gte: day(new Date().toISOString().slice(0, 10)) } }] }, data: { value: body.value } }),
    ]);
    return { ok: true };
  }

  /** Ends the scholarship for everyone today; awards that have not started yet are cancelled. */
  @Patch(":id/close")
  @Roles(...FINANCE_WRITE_ROLES)
  async close(@CurrentSchool() school: School, @Param("id") id: string) {
    const today = day(new Date().toISOString().slice(0, 10));
    const where = { schemeId: id, schoolId: school.id };
    await this.prisma.client.$transaction([
      this.prisma.client.studentScholarship.updateMany({ where: { ...where, startDate: { gt: today } }, data: { isActive: false } }),
      this.prisma.client.studentScholarship.updateMany({
        where: { ...where, startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gt: today } }] }, data: { endDate: today } }),
    ]);
    return { ok: true };
  }

  @Patch("awards/:awardId/end")
  @Roles(...FINANCE_WRITE_ROLES)
  async end(@CurrentSchool() school: School, @Param("awardId") awardId: string, @Body(new ZodValidationPipe(endSchema)) body: z.infer<typeof endSchema>) {
    const result = await this.prisma.client.studentScholarship.updateMany({
      where: { id: awardId, schoolId: school.id, OR: [{ startDate: null }, { startDate: { lte: day(body.endDate) } }] }, data: { endDate: day(body.endDate) } });
    if (!result.count) throw new BadRequestException("The leaving date cannot be before the start date.");
    return { ok: true };
  }
}
