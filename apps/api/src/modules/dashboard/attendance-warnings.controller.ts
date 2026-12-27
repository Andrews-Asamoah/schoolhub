import { Controller, Get, UseGuards } from "@nestjs/common";
import { CurrentUser, type AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { Roles } from "../../common/decorators/roles.decorator.js";
import { CurrentSchool } from "../../common/decorators/current-school.decorator.js";
import { CurrentSchoolRole } from "../../common/decorators/current-school-role.decorator.js";
import type { School } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service.js";
import { TeacherScopeService } from "../../common/scope/teacher-scope.service.js";
import { assignedClassIds } from "../../common/scope/teacher-access.js";

export const WARNING_BELOW = 80;
const MIN_DAYS = 5; // A rate over fewer marked days says little.

/** Pupils below the attendance limit: class teachers see their class, guardians their own children. */
@Controller("dashboard/attendance-warnings")
@UseGuards(SchoolTenantGuard, RolesGuard)
export class AttendanceWarningsController {
  constructor(private readonly prisma: PrismaService, private readonly scope: TeacherScopeService) {}

  @Get()
  @Roles("teacher", "guardian")
  async list(@CurrentSchool() school: School, @CurrentUser() user: AuthenticatedUser, @CurrentSchoolRole() role: string | undefined) {
    const db = this.prisma.client;
    const term = await db.term.findFirst({ where: { isCurrent: true, academicYear: { schoolId: school.id, isCurrent: true } } });
    if (!term) return [];
    const mine = role === "guardian"
      ? { guardians: { some: { guardian: { schoolId: school.id, deletedAt: null, isActive: true, profile: { userId: user.id } } } } }
      : { enrollments: { some: { termId: term.id, status: "ACTIVE" as const,
          classId: { in: (await this.scope.getAssignments(school.id, user.id)).classTeacherClassIds } } } };
    const students = await db.student.findMany({ where: { schoolId: school.id, deletedAt: null, ...mine },
      select: { id: true, profile: { select: { firstName: true, lastName: true } } } });
    const counts = await db.attendance.groupBy({ by: ["studentId", "status"], _count: { _all: true },
      where: { studentId: { in: students.map(student => student.id) }, date: { gte: term.startDate, lte: term.endDate } } });
    return students.flatMap(student => {
      const count = (status: string) => counts.find(row => row.studentId === student.id && row.status === status)?._count._all ?? 0;
      // Excused, sick and permitted absences do not count against the pupil.
      const attended = count("PRESENT") + count("LATE");
      const days = attended + count("ABSENT");
      const rate = days ? Math.floor((attended / days) * 100) : 100;
      return days >= MIN_DAYS && rate < WARNING_BELOW
        ? [{ studentId: student.id, name: `${student.profile?.firstName ?? ""} ${student.profile?.lastName ?? ""}`.trim(), rate, days }] : [];
    }).sort((a, b) => a.rate - b.rate);
  }
}
