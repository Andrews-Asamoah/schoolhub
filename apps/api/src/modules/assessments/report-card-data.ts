import { appliesToArea, markInArea, rankByPercentage } from "./assessment-entry.js";

/**
 * Builds the numbers a report card shows. Pure functions, so every rule (what
 * counts as the exam, how the class score adds up, who is ranked, what
 * attendance means) is tested without a database.
 */

/** Component types that make up the exam. Everything else the school sets counts as class score. */
export const EXAM_COMPONENT_TYPES: readonly string[] = ["FINAL_EXAM", "MOCK_EXAM"];

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface ReportComponent {
  id: string;
  componentType: string;
  maxMarks: number;
  weight: number;
  subjectStrandId?: string | null;
  subjectStrandName?: string | null;
  subjectStrandWeight?: number | null;
}

export interface ReportCell {
  componentId: string;
  marksObtained: number;
  /** The teaching area the mark was entered for; absent for a subject marked as a whole. */
  scopeKey?: string;
}

/** A teaching area as a report shows it: its name and its share of the subject's result. */
export interface ReportArea {
  id: string;
  name: string;
  weight: number;
}

/**
 * The areas a subject's report splits into: its active areas, plus any that already hold marks
 * (an area switched off mid-year still counts for the marks entered). Empty for a whole subject.
 */
export function reportAreas(
  strands: readonly { id: string; name: string; isActive: boolean; contributionPercent: number }[],
  cells: readonly { scopeKey?: string }[],
): ReportArea[] {
  return strands
    .filter((strand) => strand.isActive || cells.some((cell) => cell.scopeKey === strand.id))
    .map((strand) => ({ id: strand.id, name: strand.name, weight: strand.contributionPercent }));
}

/**
 * The areas to report on: the subject's own when known, otherwise those that components are
 * pinned to (assessments saved before components could apply to every area).
 */
function resolveReportAreas(components: readonly ReportComponent[], areas?: readonly ReportArea[]): ReportArea[] {
  if (areas?.length) return [...areas];
  const pinned = new Map<string, ReportArea>();
  for (const component of components) {
    if (component.subjectStrandId && !pinned.has(component.subjectStrandId)) {
      pinned.set(component.subjectStrandId, { id: component.subjectStrandId, name: component.subjectStrandName ?? "Teaching area", weight: component.subjectStrandWeight ?? 0 });
    }
  }
  return [...pinned.values()];
}

export function learningAreaBreakdown(components: readonly ReportComponent[], cells: readonly ReportCell[], areas?: readonly ReportArea[]) {
  return resolveReportAreas(components, areas).map((area) => {
    const areaComponents = components.filter((component) => appliesToArea(component, area.id));
    const areaWeight = areaComponents.reduce((sum, component) => sum + component.weight, 0) || 100;
    const score = areaComponents.reduce((sum, component) => {
      if (component.maxMarks <= 0) return sum;
      const own = cells.filter((cell) => cell.componentId === component.id && markInArea(cell, area.id));
      if (!own.length) return sum;
      const average = own.reduce((markSum, cell) => markSum + cell.marksObtained / component.maxMarks, 0) / own.length;
      return sum + average * component.weight / areaWeight * 100;
    }, 0);
    return { id: area.id, name: area.name, score: round2(score), contribution: round2(score * area.weight / 100), weight: area.weight };
  });
}

export interface ScoreSplit {
  /** Weighted marks from everything except the exam. */
  classScore: number;
  /** What the class score is out of: the weights the school gave those components. */
  classWeight: number;
  examScore: number;
  examWeight: number;
  /** classScore + examScore. */
  totalScore: number;
  totalWeight: number;
}

/**
 * A component contributes (marks / max) x weight, and a repeatable component
 * (three class tests, say) contributes the average of its marks, exactly as
 * marks entry does. The class score adds up every non-exam component; the
 * total is the class score plus the exam score.
 */
export function splitScore(components: readonly ReportComponent[], cells: readonly ReportCell[], areas?: readonly ReportArea[]): ScoreSplit {
  let classScore = 0;
  let classWeight = 0;
  let examScore = 0;
  let examWeight = 0;
  const reportAreaList = resolveReportAreas(components, areas);
  if (reportAreaList.length) {
    for (const area of reportAreaList) {
      const areaComponents = components.filter((component) => appliesToArea(component, area.id));
      const areaWeight = areaComponents.reduce((sum, component) => sum + component.weight, 0) || 100;
      for (const component of areaComponents) {
        const isExam = EXAM_COMPONENT_TYPES.includes(component.componentType);
        const weight = component.weight / areaWeight * area.weight;
        if (isExam) examWeight += weight; else classWeight += weight;
        const own = cells.filter((cell) => cell.componentId === component.id && markInArea(cell, area.id));
        if (!own.length || component.maxMarks <= 0) continue;
        const contribution = (own.reduce((sum, cell) => sum + cell.marksObtained / component.maxMarks, 0) / own.length) * weight;
        if (isExam) examScore += contribution; else classScore += contribution;
      }
    }
  } else for (const component of components) {
    const isExam = EXAM_COMPONENT_TYPES.includes(component.componentType);
    if (isExam) examWeight += component.weight;
    else classWeight += component.weight;
    const own = cells.filter((cell) => cell.componentId === component.id);
    if (own.length === 0 || component.maxMarks <= 0) continue;
    const contribution = (own.reduce((sum, cell) => sum + cell.marksObtained / component.maxMarks, 0) / own.length) * component.weight;
    if (isExam) examScore += contribution;
    else classScore += contribution;
  }
  return {
    classScore: round2(classScore),
    classWeight: round2(classWeight),
    examScore: round2(examScore),
    examWeight: round2(examWeight),
    totalScore: round2(classScore + examScore),
    totalWeight: round2(classWeight + examWeight),
  };
}

/** The school's own wording for a grade (the grading scale's description), or null. */
export function gradeRemark(grade: string | null, scales: readonly { grade: string; description: string }[]): string | null {
  if (!grade) return null;
  return scales.find((scale) => scale.grade === grade)?.description?.trim() || null;
}

/**
 * Overall class position and average: every pupil is ranked by their average subject percentage,
 * with equal averages sharing a position. The report prints this same average. A compulsory subject that anyone in the class has a
 * result for counts as zero for a pupil with none, so missing work never lifts a position.
 * Unfinished results count as they stand. Electives count only for those who have them.
 */
export function overallPositions(
  pupils: readonly { id: string; classId: string; results: readonly { subjectId: string; percentage: number }[] }[],
  compulsoryByClass: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, { position: number; average: number }> {
  const result = new Map<string, { position: number; average: number }>();
  for (const classId of new Set(pupils.map((pupil) => pupil.classId))) {
    const classmates = pupils.filter((pupil) => pupil.classId === classId);
    const assessed = new Set(classmates.flatMap((pupil) => pupil.results.map((row) => row.subjectId)));
    const required = [...(compulsoryByClass.get(classId) ?? [])].filter((id) => assessed.has(id));
    const rows = classmates.map((pupil) => {
      const has = new Set(pupil.results.map((row) => row.subjectId));
      const subjects = pupil.results.length + required.filter((id) => !has.has(id)).length;
      const total = pupil.results.reduce((sum, row) => sum + row.percentage, 0);
      return { id: pupil.id, percentage: subjects ? round2(total / subjects) : null };
    });
    const positions = rankByPercentage(rows);
    for (const { id, percentage } of rows) {
      if (percentage !== null) result.set(id, { position: positions.get(id)!, average: percentage });
    }
  }
  return result;
}

export interface AttendanceSummary {
  /** Days the pupil was present or late. */
  present: number;
  /** Days the register was taken for the pupil this term. */
  total: number;
  /** Whole percentage, or null when no register was taken. */
  rate: number | null;
}

const ATTENDED = new Set(["PRESENT", "LATE"]);

/** Attendance for the term from the register: present or late counts as attended. */
export function summariseAttendance(statuses: readonly string[]): AttendanceSummary | null {
  if (statuses.length === 0) return null;
  const present = statuses.filter((status) => ATTENDED.has(status)).length;
  return { present, total: statuses.length, rate: Math.round((present / statuses.length) * 100) };
}

export interface ScoreRow {
  subject: { id: string; name: string; code: string };
  totalScore: number;
  percentage: number;
  grade: string | null;
  position: number | null;
  remarks: string | null;
  template: { components: ReportComponent[]; gradeScales: { grade: string; description: string }[] };
  cells: { componentId: string; componentName: string; weight: number; marksObtained: number; maxMarks: number; percentage: number; scopeKey?: string }[];
  /** The subject's teaching areas, when it has any. */
  areas?: ReportArea[];
}

/** One subject line of a report: the stored result plus the class/exam split and the grade's remark. */
export function buildSubjectRow(row: ScoreRow) {
  const split = splitScore(row.template.components, row.cells, row.areas);
  const learningAreas = learningAreaBreakdown(row.template.components, row.cells, row.areas);
  return {
    subject: row.subject,
    totalScore: row.totalScore,
    percentage: row.percentage,
    grade: row.grade,
    position: row.position,
    remarks: row.remarks,
    classScore: split.classScore,
    classWeight: split.classWeight,
    examScore: split.examScore,
    examWeight: split.examWeight,
    totalWeight: split.totalWeight,
    gradeRemark: gradeRemark(row.grade, row.template.gradeScales),
    components: learningAreas.length ? [] : row.cells.map((cell) => ({
      name: cell.componentName,
      marksObtained: cell.marksObtained,
      maxMarks: cell.maxMarks,
      percentage: cell.percentage,
      weight: cell.weight,
    })),
    learningAreas,
  };
}

export type ReportSubjectRow = ReturnType<typeof buildSubjectRow>;

/** The pupil-level figures shown at the top of a report. */
export function buildSummary(subjects: readonly ReportSubjectRow[], standing: { position: number; average: number } | undefined, classSize: number) {
  return { average: standing?.average ?? null, subjectsGraded: subjects.length, overallPosition: standing?.position ?? null, classSize };
}
