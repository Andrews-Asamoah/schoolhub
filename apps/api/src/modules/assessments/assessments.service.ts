import { REPORTABLE_SCORE_STATUSES } from "./assessment-entry.js";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import {
  canManageAcademicContext,
} from "../../common/academic-context.js";
import { learningAreaBreakdown, reportAreas } from "./report-card-data.js";

@Injectable()
export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async listAssessmentTemplates(schoolId: string) {
    return this.prisma.client.assessmentTemplate.findMany({
      where: { schoolId, isActive: true },
      include: {
        components: { orderBy: { displayOrder: "asc" } },
        gradingSystem: { include: { gradeScales: { orderBy: { displayOrder: "asc" } } } },
      },
    });
  }

  async getStudentReportCard(
    schoolId: string,
    studentId: string,
    termId: string,
    role?: string,
    scopeClassIds?: string[],
  ) {
    const term = await this.prisma.client.term.findFirst({
      where: {
        id: termId,
        academicYear: { schoolId },
      },
      include: { academicYear: { select: { id: true, name: true, isCurrent: true } } },
    });
    if (!term) {
      throw new BadRequestException("Choose a term belonging to this school.");
    }
    if (
      !canManageAcademicContext(role) &&
      (!term.isCurrent || !term.academicYear.isCurrent)
    ) {
      throw new ForbiddenException(
        "Only the current academic year and term are available for your role.",
      );
    }
    const student = await this.prisma.client.student.findFirst({
      where: { id: studentId, schoolId, deletedAt: null },
      include: {
        profile: true,
        class: true,
      },
    });

    if (!student) {
      throw new NotFoundException("Student not found");
    }
    const enrollment = await this.prisma.client.enrollment.findFirst({
      where: {
        studentId,
        academicYearId: term.academicYearId,
        termId,
        status: { in: ["ACTIVE", "COMPLETED"] },
        student: { schoolId },
      },
      include: { class: { select: { id: true, name: true, level: true } } },
    });
    if (!enrollment) {
      throw new NotFoundException(
        "Student has no enrollment in the selected academic term.",
      );
    }
    if (role === "teacher" && !scopeClassIds?.includes(enrollment.classId)) {
      throw new NotFoundException("Student report not found.");
    }

    // A pupil sees results only once the school has published a report for the term, and then only
    // signed-off marks. Staff see work in progress.
    const released = role === "student" ? await this.publishedTemplateIds(schoolId, studentId, termId) : null;

    const scores = released && released.length === 0 ? [] : await this.prisma.client.assessmentScore.findMany({
      // Mock exams have their own results and reports; they never appear on the termly report card.
      where: {
        studentId, termId,
        template: { category: "TERMLY" },
        ...(released ? {
          status: { in: [...REPORTABLE_SCORE_STATUSES] },
          // A batch made before reports were assessment-based names no assessment.
          ...(released.includes(null) ? {} : { templateId: { in: released.filter((id): id is string => id !== null) } }),
        } : {}),
      },
      include: {
        subject: { include: { strands: { select: { id: true, name: true, isActive: true, contributionPercent: true } } } },
        template: { include: { components: { include: { subjectStrand: { select: { name: true, contributionPercent: true } } } } } },
        componentScores: { include: { component: true } },
      },
    });

    // Only the teacher's name: the teacher and profile records hold salary and home details.
    const remarks = released && released.length === 0 ? [] : await this.prisma.client.remark.findMany({
      where: { studentId, termId },
      include: {
        teacher: { select: { profile: { select: { firstName: true, otherNames: true, lastName: true } } } },
      },
    });

    return {
      student: { ...student, currentClass: student.class, class: enrollment.class },
      termId,
      academicYear: term.academicYear,
      class: enrollment.class,
      scores: scores.map(({ subject: { strands, ...subject }, ...score }) => ({
        ...score,
        subject,
        learningAreas: learningAreaBreakdown(
          score.template.components.map((component) => ({
            id: component.id,
            componentType: component.componentType,
            maxMarks: Number(component.maxMarks),
            weight: Number(component.weight),
            subjectStrandId: component.subjectStrandId,
            subjectStrandName: component.subjectStrand?.name ?? null,
            subjectStrandWeight: component.subjectStrand ? Number(component.subjectStrand.contributionPercent) : null,
          })),
          score.componentScores.map((cell) => ({ componentId: cell.componentId, marksObtained: Number(cell.marksObtained), scopeKey: cell.scopeKey })),
          reportAreas(strands.map((strand) => ({ ...strand, contributionPercent: Number(strand.contributionPercent) })), score.componentScores),
        ),
      })),
      remarks,
    };
  }

  /** The assessments behind this pupil's published reports for the term; null means an older, unnamed batch. */
  private async publishedTemplateIds(schoolId: string, studentId: string, termId: string): Promise<(string | null)[]> {
    const set = { schoolId, termId, status: "PUBLISHED" as const };
    const select = { set: { select: { assessmentTemplateId: true } } };
    const [cards, versions] = await Promise.all([
      this.prisma.client.reportCard.findMany({ where: { studentId, publishedAt: { not: null }, set }, select }),
      this.prisma.client.reportCardVersion.findMany({
        where: { schoolId, studentId, stage: "PUBLISHED", publishedAt: { not: null }, set: { termId } },
        select,
      }),
    ]);
    return [...new Set([...cards, ...versions].map((row) => row.set.assessmentTemplateId))];
  }

  async getMyReportCard(schoolId: string, userId: string, termId?: string) {
    const student = await this.prisma.client.student.findFirst({
      where: { schoolId, deletedAt: null, profile: { userId } },
      select: { id: true },
    });
    if (!student) throw new NotFoundException('Student record not found');

    let resolvedTermId = termId;
    if (!resolvedTermId) {
      const currentYear = await this.prisma.client.academicYear.findFirst({
        where: { schoolId, isCurrent: true },
        include: { terms: { where: { isCurrent: true }, take: 1 } },
      });
      resolvedTermId = currentYear?.terms[0]?.id;
    }
    if (!resolvedTermId) {
      throw new BadRequestException('No current academic term set for this school.');
    }

    return this.getStudentReportCard(schoolId, student.id, resolvedTermId, 'student');
  }
}
