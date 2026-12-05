import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { SaveAssessmentEntryInput, SubmitAssessmentEntryInput } from "@schoolhub/shared";
import { PrismaService } from "../../prisma/prisma.service.js";
import { canEnterComponentMarks, canViewMarks, isSchoolManager } from "../../common/scope/teacher-access.js";
import {
  TeacherScopeService,
  type TeacherAssignments,
} from "../../common/scope/teacher-scope.service.js";
import {
  computeStudentResult,
  rankByPercentage,
  templateSpecificity,
  validateMarks,
  type EntryComponent,
  rankedGrades,
  type RankBand,
  type ResultArea,
} from "./assessment-entry.js";
import { applyMarkChanges } from "./assessment-marks-writer.js";
import { assertAreaScope, scopeKeyOf, scopeTemplate, scopedComponents as scopeComponents, signOffAreaIds, subjectFullySigned } from "./assessment-scope.js";
import {
  LOCK_MESSAGES,
  classStats,
  cleanExcused,
  correctionAllowed,
  effectiveDeadline,
  sheetLock,
  submissionBlockers,
} from "./assessment-workflow.js";

const NO_ASSIGNMENTS: TeacherAssignments = { teacherId: null, classTeacherClassIds: [], subjectAssignments: [], subjectStrandAssignments: [] };

const categoryRank = (category: "TERMLY" | "MOCK") => (category === "TERMLY" ? 0 : 1);

/** Entering and reading a class's marks for one subject, with the access rules applied. */
@Injectable()
export class AssessmentEntryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  /** Everything the marks screen needs: roster, applicable assessments, marks so far and totals. */
  async getSheet(
    schoolId: string,
    userId: string,
    role: string | undefined,
    query: { classId: string; subjectId: string; templateId?: string; subjectStrandId?: string },
  ) {
    const ctx = await this.loadContext(schoolId, userId, role, query.classId, query.subjectId);
    if (!canViewMarks(role, ctx.assignments, query.classId, query.subjectId)) {
      throw new ForbiddenException("You do not teach this subject in this class.");
    }
    if (ctx.subject.strands.length > 0 && ctx.areas.length === 0) {
      throw new ForbiddenException("You are not assigned to a teaching area for this subject in this class.");
    }
    const templates = ctx.templates;
    const selected = templates.find((template) => template.id === query.templateId) ?? templates[0] ?? null;
    const areaOptions = ctx.areas.filter((area) => !selected || scopeComponents(selected.components, area.id).length > 0);

    const base = {
      class: ctx.klass,
      subject: ctx.subject,
      term: { id: ctx.term.id, name: ctx.term.name },
      templates: templates.map((template) => ({ id: template.id, name: template.name, category: template.category })),
      areaOptions,
    };
    if (ctx.subject.strands.length && !query.subjectStrandId) {
      return { ...base, template: null, students: [], canEdit: false, readOnlyReason: "Choose your teaching area to enter its marks. Each area submits independently; the subject total combines all area contributions." };
    }
    if (query.subjectStrandId && !areaOptions.some((area) => area.id === query.subjectStrandId)) {
      throw new ForbiddenException("That teaching area is not available for this assessment.");
    }
    if (!selected) {
      return {
        ...base,
        template: null,
        students: [],
        canEdit: false,
        area: query.subjectStrandId ? areaOptions.find((area) => area.id === query.subjectStrandId) ?? null : null,
        readOnlyReason: ctx.subject.strands.length
          ? "No assessment applies to this subject’s teaching areas yet. Ask an administrator to set one up."
          : "No assessment applies to this class and subject yet. Ask an administrator to set one up.",
      };
    }

    const sheetWhere = { subjectId: ctx.subject.id, termId: ctx.term.id, templateId: selected.id };
    const scopeKey = scopeKeyOf(query.subjectStrandId);
    const [roster, scores, pending] = await Promise.all([
      this.loadRoster(ctx.klass.id, ctx.term.id),
      this.prisma.client.assessmentScore.findMany({
        where: sheetWhere,
        select: {
          studentId: true,
          componentScores: { select: { componentId: true, occurrenceIndex: true, scopeKey: true, marksObtained: true } },
        },
      }),
      this.prisma.client.assessmentMarkCorrection.findFirst({
        where: { schoolId, classId: ctx.klass.id, status: "PENDING", scopeKey, ...sheetWhere },
        select: { id: true, requestedAt: true, requestedById: true },
      }),
    ]);
    const byStudent = new Map(scores.map((row) => [row.studentId, row]));
    const submission = selected.submissions.find((item) => item.scopeKey === scopeKey) ?? null;
    const scopedComponents = scopeComponents(selected.components, query.subjectStrandId);
    // One sheet's own result is marked out of its area alone; the subject's grade combines every area.
    const sheetAreas = query.subjectStrandId ? selected.areas.filter((area) => area.id === query.subjectStrandId) : undefined;
    const excused = new Set(submission?.excusedStudentIds ?? []);

    const students = roster.map((student) => {
      const allCells = (byStudent.get(student.id)?.componentScores ?? []).map((cell) => ({
        componentId: cell.componentId,
        occurrenceIndex: cell.occurrenceIndex,
        scopeKey: cell.scopeKey,
        marks: Number(cell.marksObtained),
      }));
      const cells = allCells.filter((cell) => cell.scopeKey === scopeKey);
      const result = computeStudentResult(scopedComponents, cells, selected.bands, selected.method, sheetAreas);
      const aggregate = computeStudentResult(selected.components, allCells, selected.bands, selected.method, selected.areas);
      return {
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        name: student.name,
        marks: cells.map(({ componentId, occurrenceIndex, marks }) => ({ componentId, occurrenceIndex, marks })),
        totalScore: result.totalScore,
        percentage: result.percentage,
        aggregatePercentage: aggregate.percentage,
        aggregateComplete: aggregate.complete,
        grade: aggregate.complete ? aggregate.grade : null,
        complete: result.complete,
        excused: excused.has(student.id),
        position: null as number | null,
      };
    });
    const ranks = rankByPercentage(
      students.map((student) => ({ id: student.studentId, percentage: student.aggregateComplete ? student.aggregatePercentage : null })),
    );
    for (const student of students) student.position = ranks.get(student.studentId) ?? null;
    if (selected.method === "CLASS_RANK") {
      // Graded against set boundaries, or else against classmates (only complete results count towards the class).
      const graded = rankedGrades(
        students.filter((student) => student.aggregateComplete).map((student) => ({ id: student.studentId, percentage: student.aggregatePercentage })),
        selected.bands,
        selected.boundaries,
      );
      for (const student of students) student.grade = graded.get(student.studentId)?.grade ?? null;
    }

    const canEnterAnyComponent = scopedComponents.some((component) =>
      canEnterComponentMarks(role, ctx.assignments, query.classId, query.subjectId, component.subjectStrandId),
    );
    const deadline = effectiveDeadline(selected.deadline, selected.extensions, ctx.assignments.teacherId);
    const lock = sheetLock({
      templateLocked: selected.isLocked,
      submitted: submission !== null,
      deadline,
      now: new Date(),
      canEnterAnyComponent,
    });

    return {
      ...base,
      template: {
        id: selected.id,
        name: selected.name,
        deadline,
        components: scopedComponents.map((component) => ({
          id: component.id,
          name: component.name,
          maxMarks: component.maxMarks,
          weight: component.weight,
          isRequired: component.isRequired,
          slots: component.isRepeatable ? Math.max(component.expectedCount, 1) : 1,
          subjectStrandId: component.subjectStrandId ?? null,
          subjectStrandName: component.subjectStrandName ?? null,
          canEdit: lock === null && canEnterComponentMarks(
            role, ctx.assignments, query.classId, query.subjectId, component.subjectStrandId,
          ),
          canCorrect: canEnterComponentMarks(role, ctx.assignments, query.classId, query.subjectId, component.subjectStrandId),
        })),
        grades: selected.bands,
        gradingMethod: selected.method,
        boundaries: selected.boundaries
          ? selected.bands.slice(0, -1).flatMap((band) => selected.boundaries![band.grade] === undefined ? [] : [{ grade: band.grade, minScore: selected.boundaries![band.grade]! }])
          : null,
      },
      students,
      area: query.subjectStrandId ? areaOptions.find((area) => area.id === query.subjectStrandId) ?? null : null,
      stats: classStats(students.filter((student) => student.complete).map((student) => student.percentage)),
      canEdit: lock === null,
      readOnlyReason: lock ? LOCK_MESSAGES[lock] : null,
      lock,
      submission: submission
        ? { submittedAt: submission.submittedAt, note: submission.note, excusedCount: excused.size }
        : null,
      canSubmit: lock === null && canEnterAnyComponent,
      canRequestCorrection: correctionAllowed(lock) && canEnterAnyComponent && !pending,
      pendingCorrection: pending ? { id: pending.id, requestedAt: pending.requestedAt } : null,
    };
  }

  /** Saves a batch of marks, recomputes totals, grades and class positions, and returns the fresh sheet. */
  async saveEntries(
    schoolId: string,
    userId: string,
    role: string | undefined,
    input: SaveAssessmentEntryInput,
  ) {
    await this.persistEntries(schoolId, userId, role, input);
    return this.getSheet(schoolId, userId, role, {
      classId: input.classId,
      subjectId: input.subjectId,
      templateId: input.templateId,
      subjectStrandId: input.subjectStrandId,
    });
  }

  /**
   * The one write path for typed and uploaded marks: access, lock, roster and range
   * checks, then a single transaction that stores the marks and rebuilds the
   * class's results. `via` is recorded in the audit trail.
   */
  async persistEntries(
    schoolId: string,
    userId: string,
    role: string | undefined,
    input: SaveAssessmentEntryInput,
    via: "ENTRY" | "IMPORT" = "ENTRY",
  ) {
    const ctx = await this.loadContext(schoolId, userId, role, input.classId, input.subjectId);
    if (input.termId && input.termId !== ctx.term.id) throw new ConflictException("The academic term changed. Your draft was preserved; return to its original term before saving.");
    const template = ctx.templates.find((item) => item.id === input.templateId);
    if (!template) throw new BadRequestException("That assessment does not apply to this class and subject.");
    assertAreaScope(template, ctx.areas, input.subjectStrandId);
    const sheet = scopeTemplate(template, input.subjectStrandId);
    const scopedComponents = sheet.components;
    this.assertEditable(sheet, ctx.assignments.teacherId);

    const roster = await this.loadRoster(ctx.klass.id, ctx.term.id);
    const rosterIds = new Set(roster.map((student) => student.id));
    if (input.entries.some((entry) => !rosterIds.has(entry.studentId))) {
      throw new BadRequestException("Marks can only be entered for pupils enrolled in this class this term.");
    }
    const problems = validateMarks(input.entries, scopedComponents);
    if (problems.length) {
      throw new BadRequestException(problems.slice(0, 3).map((problem) => problem.message).join(" "));
    }
    const componentById = new Map(scopedComponents.map((component) => [component.id, component]));
    const unauthorized = input.entries.find((entry) => {
      const component = componentById.get(entry.componentId);
      return !component || !canEnterComponentMarks(
        role, ctx.assignments, input.classId, input.subjectId, component.subjectStrandId,
      );
    });
    if (unauthorized) {
      throw new ForbiddenException("You can only enter marks for the teaching areas assigned to you in this class.");
    }

    await this.prisma.client.$transaction(
      (tx) =>
        applyMarkChanges(tx, {
          schoolId,
          userId,
          termId: ctx.term.id,
          classId: ctx.klass.id,
          subjectId: ctx.subject.id,
          template,
          scopeKey: sheet.scopeKey,
          roster: roster.map((student) => student.id),
          changes: input.entries,
          allowLockedScores: isSchoolManager(role),
          source: { kind: via },
        }),
      { timeout: 30_000 },
    );
  }

  /**
   * A teacher (or manager) signs the sheet off. Every pupil must have a complete
   * result or be excused (absent, exempt). Signing off freezes direct editing;
   * later changes need a reviewed correction.
   */
  async submit(schoolId: string, userId: string, role: string | undefined, input: SubmitAssessmentEntryInput) {
    const ctx = await this.loadContext(schoolId, userId, role, input.classId, input.subjectId);
    const template = ctx.templates.find((item) => item.id === input.templateId);
    if (!template) throw new BadRequestException("That assessment does not apply to this class and subject.");
    assertAreaScope(template, ctx.areas, input.subjectStrandId);
    const sheet = scopeTemplate(template, input.subjectStrandId);
    const { scopeKey } = sheet;
    const scopedComponents = sheet.components;
    const canEnter = scopedComponents.some((component) =>
      canEnterComponentMarks(role, ctx.assignments, input.classId, input.subjectId, component.subjectStrandId),
    );
    if (!canEnter) throw new ForbiddenException("Only a teacher assigned to this subject can submit these marks.");
    this.assertEditable(sheet, ctx.assignments.teacherId);

    const roster = await this.loadRoster(ctx.klass.id, ctx.term.id);
    const rosterIds = roster.map((student) => student.id);
    const scores = await this.prisma.client.assessmentScore.findMany({
      where: { subjectId: ctx.subject.id, termId: ctx.term.id, templateId: template.id, studentId: { in: rosterIds } },
      select: { studentId: true, componentScores: { where: { scopeKey }, select: { componentId: true, occurrenceIndex: true, scopeKey: true, marksObtained: true } } },
    });
    const sheetAreas = input.subjectStrandId ? template.areas.filter((area) => area.id === input.subjectStrandId) : undefined;
    const progress = new Map(
      scores.map((row) => {
        const result = computeStudentResult(
          scopedComponents,
          row.componentScores.map((cell) => ({ componentId: cell.componentId, occurrenceIndex: cell.occurrenceIndex, scopeKey: cell.scopeKey, marks: Number(cell.marksObtained) })),
          template.bands,
          template.method,
          sheetAreas,
        );
        return [row.studentId, { complete: result.complete, hasMarks: row.componentScores.length > 0 }] as const;
      }),
    );
    const excused = cleanExcused(input.excusedStudentIds, rosterIds);
    const blockers = submissionBlockers(rosterIds, progress, new Set(excused));
    if (blockers.length) {
      throw new BadRequestException(
        `${blockers.length} pupil${blockers.length === 1 ? " is" : "s are"} not finished. Enter their marks or mark them as excused before submitting.`,
      );
    }

    try {
      await this.prisma.client.$transaction(async (tx) => {
        await tx.assessmentEntrySubmission.create({
          data: {
            schoolId,
            templateId: template.id,
            classId: ctx.klass.id,
            subjectId: ctx.subject.id,
            subjectStrandId: input.subjectStrandId ?? null,
            scopeKey,
            termId: ctx.term.id,
            submittedById: userId,
            note: input.note ?? null,
            excusedStudentIds: excused,
          },
        });
        // Decide inside the transaction, after our own sign-off is written, so two teachers
        // signing off the last two areas at the same moment cannot both see the other as missing.
        const areaIds = signOffAreaIds(template);
        const signed = areaIds.length
          ? await tx.assessmentEntrySubmission.findMany({
              where: { schoolId, templateId: template.id, classId: ctx.klass.id, subjectId: ctx.subject.id, termId: ctx.term.id, scopeKey: { in: areaIds } },
              select: { scopeKey: true },
            })
          : [];
        if (subjectFullySigned(areaIds, signed.map((row) => row.scopeKey))) {
          await tx.assessmentScore.updateMany({
            where: { subjectId: ctx.subject.id, termId: ctx.term.id, templateId: template.id, studentId: { in: rosterIds } },
            data: { status: "SUBMITTED" },
          });
        }
        await tx.auditLog.create({
          data: {
            schoolId,
            userId,
            action: "UPDATE",
            entityType: "AssessmentSubmission",
            entityId: `${template.id}:${ctx.klass.id}:${ctx.subject.id}:${ctx.term.id}:${scopeKey}`,
            newValues: { submitted: true, excusedStudentIds: excused },
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("These marks have already been submitted.");
      }
      throw error;
    }
    return this.getSheet(schoolId, userId, role, { classId: input.classId, subjectId: input.subjectId, templateId: template.id, subjectStrandId: input.subjectStrandId });
  }

  /** Throws the reason a sheet can't be edited directly (locked, submitted or past its deadline). */
  assertEditable(
    template: { isLocked: boolean; deadline: Date | null; extensions: { teacherId: string | null; deadline: Date }[]; submission: unknown },
    teacherId: string | null,
  ) {
    const lock = sheetLock({
      templateLocked: template.isLocked,
      submitted: template.submission !== null,
      deadline: effectiveDeadline(template.deadline, template.extensions, teacherId),
      now: new Date(),
      canEnterAnyComponent: true,
    });
    if (lock) throw new ForbiddenException(LOCK_MESSAGES[lock]);
  }

  // ---------------------------------------------------------------- helpers

  async loadContext(
    schoolId: string,
    userId: string,
    role: string | undefined,
    classId: string,
    subjectId: string,
  ) {
    const db = this.prisma.client;
    const term = await db.term.findFirst({
      where: { isCurrent: true, academicYear: { schoolId, isCurrent: true } },
      select: { id: true, name: true, termNumber: true, academicYearId: true },
    });
    if (!term) throw new BadRequestException("No academic term is currently selected for this school.");

    const [klass, subject, link, assignments] = await Promise.all([
      db.class.findFirst({
        where: { id: classId, schoolId, deletedAt: null },
        select: { id: true, name: true, level: true, departmentId: true },
      }),
      db.subject.findFirst({ where: { id: subjectId, schoolId }, select: { id: true, name: true, code: true, strands: { where: { isActive: true }, select: { id: true, name: true, code: true, teacherId: true, contributionPercent: true } } } }),
      db.classSubject.findFirst({ where: { classId, subjectId }, select: { id: true } }),
      role === "teacher" ? this.teacherScope.getAssignments(schoolId, userId) : Promise.resolve(NO_ASSIGNMENTS),
    ]);
    if (!klass) throw new NotFoundException("Class not found.");
    if (!subject) throw new NotFoundException("Subject not found.");
    // Every active area, whoever the caller is: a subject's result combines all of them.
    const resultAreas: ResultArea[] = subject.strands.map((strand) => ({ id: strand.id, weight: Number(strand.contributionPercent) }));
    if (!link) throw new BadRequestException(`${klass.name} does not take ${subject.name}.`);

    const [rows, extensionRows, submissionRows, boundaryRows] = await Promise.all([
      db.assessmentTemplate.findMany({
      // A mock belongs to one academic year, so only this year's mocks are open for entry.
      where: { schoolId, isActive: true, OR: [{ academicYearId: null }, { academicYearId: term.academicYearId }] },
      include: {
        classes: { select: { classId: true } },
        components: {
          orderBy: { displayOrder: "asc" },
          include: { subjectStrand: { select: { id: true, name: true, subjectId: true, contributionPercent: true } } },
        },
        gradingSystem: { include: { gradeScales: { orderBy: { displayOrder: "asc" } } } },
      },
      }),
      db.assessmentExtension.findMany({ where: { classId, template: { schoolId } }, select: { templateId: true, teacherId: true, deadline: true } }),
      db.assessmentEntrySubmission.findMany({
        where: { schoolId, classId, subjectId, termId: term.id },
        select: { templateId: true, subjectStrandId: true, scopeKey: true, submittedAt: true, note: true, excusedStudentIds: true },
      }),
      // Mark boundaries are set per assessment, subject and term (WAEC resets them every year).
      db.assessmentGradeBoundary.findMany({
        where: { schoolId, subjectId, termId: term.id },
        select: { templateId: true, grade: true, minScore: true },
      }),
    ]);
    const boundariesByTemplate = new Map<string, Record<string, number>>();
    for (const row of boundaryRows) {
      const own = boundariesByTemplate.get(row.templateId) ?? {};
      own[row.grade] = Number(row.minScore);
      boundariesByTemplate.set(row.templateId, own);
    }
    const submissionByTemplate = new Map<string, typeof submissionRows>();
    for (const row of submissionRows) submissionByTemplate.set(row.templateId, [...(submissionByTemplate.get(row.templateId) ?? []), row]);
    const templates = rows
      .map((row) => ({
        row,
        score: templateSpecificity(
          {
            isActive: row.isActive,
            termNumber: row.termNumber,
            subjectCode: row.subjectCode,
            classId: row.classId,
            classIds: row.classes.map((item) => item.classId),
            classLevel: row.classLevel,
            departmentId: row.departmentId,
          },
          klass,
          subject.code,
          term.termNumber,
        ),
      }))
      .filter((item): item is { row: (typeof rows)[number]; score: number } => item.score !== null)
      .filter(({ row }) => row.components.every((component) =>
        !component.subjectStrand || component.subjectStrand.subjectId === subjectId,
      ))
      // Termly assessments always come first so a mock never becomes the default sheet.
      .sort((a, b) => categoryRank(a.row.category) - categoryRank(b.row.category) || (a.row.category === "MOCK" ? (a.row.sequence ?? 0) - (b.row.sequence ?? 0) : b.score - a.score) || a.row.name.localeCompare(b.row.name))
      .map(({ row }) => ({
        id: row.id,
        name: row.name,
        category: row.category,
        isLocked: row.isLocked,
        deadline: row.deadline,
        areas: resultAreas,
        extensions: extensionRows.filter((item) => item.templateId === row.id).map((item) => ({ teacherId: item.teacherId, deadline: item.deadline })),
        submissions: submissionByTemplate.get(row.id) ?? [],
        method: row.gradingSystem.method,
        boundaries: row.gradingSystem.method === "CLASS_RANK" ? boundariesByTemplate.get(row.id) ?? null : null,
        components: row.components.map(
          (component): EntryComponent & { name: string } => ({
            id: component.id,
            name: component.name,
            maxMarks: Number(component.maxMarks),
            weight: Number(component.weight),
            isRequired: component.isRequired,
            isRepeatable: component.isRepeatable,
            expectedCount: component.expectedCount,
            subjectStrandId: component.subjectStrandId,
            subjectStrandName: component.subjectStrand?.name ?? null,
            subjectStrandWeight: component.subjectStrand ? Number(component.subjectStrand.contributionPercent) : null,
          }),
        ),
        bands: row.gradingSystem.gradeScales.map(
          (scale): RankBand & { description: string } => ({
            grade: scale.grade,
            description: scale.description,
            minScore: Number(scale.minScore),
            maxScore: Number(scale.maxScore),
            gradePoint: Number(scale.gradePoint),
          }),
        ),
      }));

    const assignedAreas = new Set(assignments.subjectStrandAssignments.filter((assignment) => assignment.classId === classId && assignment.subjectId === subjectId).map((assignment) => assignment.subjectStrandId));
    const areas = subject.strands
      .filter((strand) => role !== "teacher" || assignedAreas.has(strand.id))
      .map((strand) => ({ id: strand.id, name: strand.name, code: strand.code, contributionPercent: Number(strand.contributionPercent) }));
    return { term, klass, subject, assignments, areas, templates };
  }

  async loadRoster(classId: string, termId: string) {
    const enrollments = await this.prisma.client.enrollment.findMany({
      where: { classId, termId, status: "ACTIVE", student: { deletedAt: null } },
      select: {
        student: {
          select: { id: true, admissionNumber: true, profile: { select: { firstName: true, otherNames: true, lastName: true } } },
        },
      },
    });
    return enrollments
      .map(({ student }) => ({
        id: student.id,
        admissionNumber: student.admissionNumber,
        name: [student.profile.firstName, student.profile.otherNames, student.profile.lastName].filter(Boolean).join(" "),
        sort: `${student.profile.lastName} ${student.profile.firstName}`.toLowerCase(),
      }))
      .sort((a, b) => a.sort.localeCompare(b.sort));
  }
}
