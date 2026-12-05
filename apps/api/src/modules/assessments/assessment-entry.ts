/**
 * Rules for entering and totalling marks. Pure functions, no database, so the
 * arithmetic that decides a pupil's grade can be tested directly.
 */
import { gradeFromBoundaries } from "@schoolhub/shared";

export interface TemplateScope {
  isActive: boolean;
  termNumber: number | null;
  subjectCode: string | null;
  classId: string | null;
  classIds: string[];
  classLevel: string | null;
  departmentId: string | null;
}

export interface TargetClass {
  id: string;
  level: string;
  departmentId: string | null;
}

/**
 * How specifically a template is aimed at this class, or null if it is aimed at
 * other classes. No class limits at all means every class, scoring 0.
 */
export function classScopeScore(
  template: Pick<TemplateScope, "classId" | "classIds" | "classLevel" | "departmentId">,
  target: TargetClass,
): number | null {
  const limitsClass =
    template.classId != null || template.classIds.length > 0 || template.classLevel != null || template.departmentId != null;
  if (!limitsClass) return 0;
  if (template.classId === target.id || template.classIds.includes(target.id)) return 8;
  if (template.classLevel != null && template.classLevel === target.level) return 4;
  if (template.departmentId != null && template.departmentId === target.departmentId) return 2;
  return null;
}

/**
 * The classes an assessment is aimed at. A class that belongs to a year only counts in that year;
 * a year-agnostic class counts in every year.
 */
export function coveredClasses<C extends TargetClass & { academicYearId: string | null }>(
  template: Pick<TemplateScope, "classId" | "classIds" | "classLevel" | "departmentId">,
  classes: readonly C[],
  academicYearId?: string,
): C[] {
  return classes.filter(
    (klass) => (!academicYearId || !klass.academicYearId || klass.academicYearId === academicYearId) && classScopeScore(template, klass) !== null,
  );
}

/**
 * Marks that count towards reports and analysis. A sheet is signed off (SUBMITTED) by its
 * teacher; the later states are the same marks after review. Drafts are still being typed.
 */
export const REPORTABLE_SCORE_STATUSES = ["SUBMITTED", "REVIEWED", "FINAL"] as const;

/**
 * How specifically a template is meant for this class, subject and term, or
 * null if it does not apply. A template with no class/subject/term limits
 * applies to everything but is the least specific.
 */
export function templateSpecificity(
  template: TemplateScope,
  target: TargetClass,
  subjectCode: string,
  termNumber: number,
): number | null {
  if (!template.isActive) return null;
  if (template.termNumber != null && template.termNumber !== termNumber) return null;
  if (template.subjectCode && template.subjectCode.toLowerCase() !== subjectCode.toLowerCase()) return null;

  const classScore = classScopeScore(template, target);
  if (classScore === null) return null;
  let score = classScore;
  if (template.subjectCode) score += 16;
  if (template.termNumber != null) score += 1;
  return score;
}

export interface EntryComponent {
  id: string;
  maxMarks: number;
  weight: number;
  isRequired: boolean;
  isRepeatable: boolean;
  expectedCount: number;
  subjectStrandId?: string | null;
  subjectStrandName?: string | null;
  subjectStrandWeight?: number | null;
  canEdit?: boolean;
}

export interface MarkCell {
  componentId: string;
  occurrenceIndex: number;
  marks: number;
  /** The teaching area the mark was entered for. Absent for a mark on a subject without areas. */
  scopeKey?: string;
}

/** A teaching area as marks are totalled: its id and its share of the subject's result. */
export interface ResultArea {
  id: string;
  weight: number;
}

/** A component with no teaching area of its own applies to every area; a pinned one only to its own. */
export const appliesToArea = (component: { subjectStrandId?: string | null }, areaId: string): boolean =>
  !component.subjectStrandId || component.subjectStrandId === areaId;

/**
 * The areas a result is split over: the subject's own, when the caller knows them, otherwise
 * the areas that components are pinned to (assessments saved before components could apply to
 * every area). No areas means the subject is marked as a whole.
 */
export function resolveAreas(
  components: readonly { subjectStrandId?: string | null; subjectStrandWeight?: number | null }[],
  areas?: readonly ResultArea[],
): ResultArea[] {
  if (areas?.length) return [...areas];
  const pinned = new Map<string, ResultArea>();
  for (const component of components) {
    if (component.subjectStrandId && !pinned.has(component.subjectStrandId)) {
      pinned.set(component.subjectStrandId, { id: component.subjectStrandId, weight: component.subjectStrandWeight ?? 0 });
    }
  }
  return [...pinned.values()];
}

/** A mark counts towards an area when it was entered for it, or carries no area at all. */
export const markInArea = (cell: { scopeKey?: string }, areaId: string): boolean => cell.scopeKey == null || cell.scopeKey === areaId;

export interface GradeBand {
  grade: string;
  minScore: number;
  gradePoint: number;
}

/** How a grading system turns marks into grades; mirrors the GradingMethod enum. */
export type GradingMethod = "SCORE_BANDS" | "CLASS_RANK";

/** A CLASS_RANK band: maxScore is the cumulative share of the class (from the top) it reaches. */
export interface RankBand extends GradeBand {
  maxScore: number;
}

export interface StudentResult {
  totalScore: number;
  percentage: number;
  /** Every required component has at least one mark. A grade is only given when true. */
  complete: boolean;
  grade: string | null;
  gradePoint: number | null;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * A component contributes (marks / max) x weight. A repeatable component (for
 * example three quizzes) contributes the average of the marks entered. The
 * percentage is out of the total weight, so unfinished work shows as a lower
 * percentage but gets no grade until every required component has a mark.
 */
export function computeStudentResult(
  components: EntryComponent[],
  cells: MarkCell[],
  bands: GradeBand[],
  method: GradingMethod = "SCORE_BANDS",
  areas?: readonly ResultArea[],
): StudentResult {
  let totalScore = 0;
  let totalWeight = 0;
  let complete = true;
  const cellsByComponent = new Map<string, MarkCell[]>();
  for (const cell of cells) {
    const bucket = cellsByComponent.get(cell.componentId);
    if (bucket) bucket.push(cell);
    else cellsByComponent.set(cell.componentId, [cell]);
  }

  /** Marks for one component, optionally only those entered for one area. */
  const marksFor = (component: EntryComponent, areaId?: string) =>
    (cellsByComponent.get(component.id) ?? []).filter((cell) => areaId === undefined || markInArea(cell, areaId));

  const resultAreas = resolveAreas(components, areas);
  if (resultAreas.length > 0) {
    // Each area is marked out of its own components, then counts for its share of the subject.
    for (const area of resultAreas) {
      const own = components.filter((component) => appliesToArea(component, area.id));
      const areaWeight = own.reduce((sum, component) => sum + component.weight, 0);
      totalWeight += area.weight;
      for (const component of own) {
        const marks = marksFor(component, area.id);
        if (marks.length === 0) {
          if (component.isRequired) complete = false;
          continue;
        }
        const average = marks.reduce((sum, cell) => sum + cell.marks / component.maxMarks, 0) / marks.length;
        if (areaWeight > 0) totalScore += average * (component.weight / areaWeight) * area.weight;
      }
    }
  } else {
    for (const component of components) {
      totalWeight += component.weight;
      const marks = marksFor(component);
      if (marks.length === 0) {
        if (component.isRequired) complete = false;
        continue;
      }
      const average = marks.reduce((sum, cell) => sum + cell.marks / component.maxMarks, 0) / marks.length;
      totalScore += average * component.weight;
    }
  }

  const percentage = totalWeight > 0 ? round2((totalScore / totalWeight) * 100) : 0;
  let grade: string | null = null;
  let gradePoint: number | null = null;
  // A class-ranked grade depends on everyone else's marks, so it is assigned afterwards
  // for the whole class by classRankGrades; a single pupil can't be graded in isolation.
  if (complete && method === "SCORE_BANDS") {
    // Highest band whose minimum the percentage reaches, so gaps such as 79.5 still land somewhere.
    const band = [...bands].sort((a, b) => b.minScore - a.minScore).find((item) => percentage >= item.minScore);
    if (band) {
      grade = band.grade;
      gradePoint = band.gradePoint;
    }
  }
  return { totalScore: round2(totalScore), percentage, complete, grade, gradePoint };
}

/**
 * Class-ranked (stanine) grading. Each pupil's position is the share of their class
 * that did better, counting half of any tied pupils (the percentile-rank midpoint), so
 * pupils on equal marks always get the same grade and one tie never swallows a whole
 * band. That share is then looked up in cumulative bands, e.g. 4, 11, 23, ... 100:
 * a pupil with 3.3% of the class above them is in the top 4%, so grade 1.
 *
 * Pass only pupils who have a complete result; incomplete pupils get no grade and
 * do not count towards the class size.
 */
export function classRankGrades<T extends string>(
  rows: { id: T; percentage: number }[],
  bands: RankBand[],
): Map<T, { grade: string; gradePoint: number }> {
  const result = new Map<T, { grade: string; gradePoint: number }>();
  if (rows.length === 0 || bands.length === 0) return result;
  const ordered = [...bands].sort((a, b) => a.maxScore - b.maxScore);
  const sorted = [...rows].sort((a, b) => b.percentage - a.percentage);

  let start = 0;
  while (start < sorted.length) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1]!.percentage === sorted[start]!.percentage) end++;
    const tied = end - start + 1;
    const topShare = ((start + tied / 2) / sorted.length) * 100;
    // Tiny tolerance so exact boundaries (e.g. 4% of 25 pupils) are not lost to float error.
    const band = ordered.find((item) => topShare <= item.maxScore + 1e-9) ?? ordered[ordered.length - 1]!;
    for (let index = start; index <= end; index++) {
      result.set(sorted[index]!.id, { grade: band.grade, gradePoint: band.gradePoint });
    }
    start = end + 1;
  }
  return result;
}

/** Minimum percentage for each grade except the lowest, as set for one assessment, subject and term. */
export type GradeBoundaries = Readonly<Record<string, number>>;

/**
 * Grades a class-ranked (stanine) sheet. WAEC publishes no fixed BECE boundaries; it sets
 * mark cut-offs per subject and year. When the school has set boundaries for this sheet,
 * every pupil is graded by the mark alone, so one pupil's marks never move another's grade.
 * Without boundaries, grades come from each pupil's position in the class (classRankGrades).
 */
export function rankedGrades<T extends string>(
  rows: { id: T; percentage: number }[],
  bands: RankBand[],
  boundaries?: GradeBoundaries | null,
): Map<T, { grade: string; gradePoint: number }> {
  if (!boundaries || Object.keys(boundaries).length === 0) return classRankGrades(rows, bands);
  const result = new Map<T, { grade: string; gradePoint: number }>();
  if (bands.length === 0) return result;
  const best = [...bands].sort((a, b) => a.maxScore - b.maxScore);
  for (const row of rows) {
    const band = gradeFromBoundaries(row.percentage, best, boundaries);
    result.set(row.id, { grade: band.grade, gradePoint: band.gradePoint });
  }
  return result;
}

/** Standard competition ranking (1, 2, 2, 4) among rows that have a percentage. */
export function rankByPercentage<T extends string>(rows: { id: T; percentage: number | null }[]): Map<T, number> {
  const ranked = rows
    .filter((row): row is { id: T; percentage: number } => row.percentage != null)
    .sort((a, b) => b.percentage - a.percentage);
  const positions = new Map<T, number>();
  ranked.forEach((row, index) => {
    const previous = ranked[index - 1];
    positions.set(row.id, previous && previous.percentage === row.percentage ? positions.get(previous.id)! : index + 1);
  });
  return positions;
}

export interface MarkProblem {
  componentId: string;
  studentId: string;
  message: string;
}

/** Checks entered marks against each component's limits. */
export function validateMarks(
  entries: { studentId: string; componentId: string; occurrenceIndex: number; marks: number | null }[],
  components: EntryComponent[],
): MarkProblem[] {
  const byId = new Map(components.map((component) => [component.id, component]));
  const problems: MarkProblem[] = [];
  for (const entry of entries) {
    const base = { componentId: entry.componentId, studentId: entry.studentId };
    const component = byId.get(entry.componentId);
    if (!component) {
      problems.push({ ...base, message: "This component does not belong to the chosen assessment." });
      continue;
    }
    const slots = component.isRepeatable ? Math.max(component.expectedCount, 1) : 1;
    if (!Number.isInteger(entry.occurrenceIndex) || entry.occurrenceIndex < 0 || entry.occurrenceIndex >= slots) {
      problems.push({ ...base, message: "This entry does not exist for the component." });
      continue;
    }
    if (entry.marks == null) continue; // clearing a mark is always allowed
    if (!Number.isFinite(entry.marks) || entry.marks < 0 || entry.marks > component.maxMarks) {
      problems.push({ ...base, message: `Marks must be between 0 and ${component.maxMarks}.` });
    }
  }
  return problems;
}
