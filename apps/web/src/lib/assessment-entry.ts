/** Types and pure logic for the marks-entry sheet, kept apart from the screen so they can be tested. */

export interface EntryComponent {
  id: string;
  name: string;
  maxMarks: number;
  weight: number;
  isRequired: boolean;
  slots: number;
  subjectStrandId: string | null;
  subjectStrandName: string | null;
  canEdit: boolean;
  canCorrect: boolean;
}

export interface EntryStudent {
  studentId: string;
  admissionNumber: string | null;
  name: string;
  marks: { componentId: string; occurrenceIndex: number; marks: number }[];
  totalScore: number;
  percentage: number;
  aggregatePercentage: number;
  aggregateComplete: boolean;
  grade: string | null;
  complete: boolean;
  excused: boolean;
  position: number | null;
}

/** A typed mark that has not been saved yet, with the saved value it was typed over. */
export interface DraftCell {
  value: string;
  expectedMarks: number | null;
}

export const cellKey = (studentId: string, componentId: string, slot: number) => `${studentId}|${componentId}|${slot}`;

/** The pupils currently marked absent or excused: the unsaved choice wins over the saved one. */
export function excusedStudentIds(
  students: readonly { studentId: string; excused: boolean }[],
  excuseDraft: Readonly<Record<string, boolean>>,
): Set<string> {
  const ids = new Set<string>();
  for (const student of students) if (excuseDraft[student.studentId] ?? student.excused) ids.add(student.studentId);
  return ids;
}

/**
 * How the absence choices differ from what is saved: pupils who are excused but still have
 * recorded marks (which must be cleared first), and whether any choice has been changed.
 */
export function excuseSummary(
  students: readonly { studentId: string; excused: boolean; marks: readonly unknown[] }[],
  excusedIds: ReadonlySet<string>,
  excuseDraft: Readonly<Record<string, boolean>>,
) {
  let conflicts = 0;
  let hasChanges = false;
  for (const student of students) {
    if (excusedIds.has(student.studentId) && student.marks.length > 0 && !student.excused) conflicts += 1;
    const chosen = excuseDraft[student.studentId];
    if (chosen !== undefined && chosen !== student.excused) hasChanges = true;
  }
  return { conflicts, hasChanges };
}

/** Grade letter to the school's own wording for it, so a table row does not search the scale. */
export function gradeDescriptions(grades: readonly { grade: string; description: string }[]): Map<string, string> {
  return new Map(grades.map((band) => [band.grade, band.description]));
}

export interface DraftChange {
  studentId: string;
  componentId: string;
  occurrenceIndex: number;
  marks: number | null;
  expectedMarks: number | null;
  valid: boolean;
}

/**
 * The cells whose typed value differs from the saved one. A blank clears the mark; anything that
 * is not a number from 0 up to the component's maximum is flagged invalid rather than dropped.
 */
export function draftChanges(
  draft: Readonly<Record<string, DraftCell>>,
  saved: ReadonlyMap<string, string>,
  maxByComponent: ReadonlyMap<string, number>,
): DraftChange[] {
  const result: DraftChange[] = [];
  for (const [key, raw] of Object.entries(draft)) {
    const [studentId = "", componentId = "", slot = "0"] = key.split("|");
    const value = raw.value.trim();
    if (value === (saved.get(key) ?? "")) continue;
    const marks = value === "" ? null : Number(value);
    const max = maxByComponent.get(componentId) ?? 0;
    const valid = marks === null || (Number.isFinite(marks) && marks >= 0 && marks <= max);
    result.push({ studentId, componentId, occurrenceIndex: Number(slot), marks, expectedMarks: raw.expectedMarks, valid });
  }
  return result;
}

const NO_CELLS: Readonly<Record<string, DraftCell>> = Object.freeze({});
export const noDraftCells = NO_CELLS;

/**
 * Splits the draft by pupil so a table row only receives its own cells. A pupil whose cells did
 * not change keeps the same object as before, which lets an unchanged row skip rendering.
 */
export function groupDraftByStudent(
  draft: Readonly<Record<string, DraftCell>>,
  previous: ReadonlyMap<string, Readonly<Record<string, DraftCell>>> = new Map(),
): Map<string, Readonly<Record<string, DraftCell>>> {
  const grouped = new Map<string, Record<string, DraftCell>>();
  for (const [key, cell] of Object.entries(draft)) {
    const studentId = key.slice(0, key.indexOf("|"));
    const slice = grouped.get(studentId);
    if (slice) slice[key] = cell;
    else grouped.set(studentId, { [key]: cell });
  }
  const result = new Map<string, Readonly<Record<string, DraftCell>>>();
  for (const [studentId, slice] of grouped) {
    const before = previous.get(studentId);
    const same = before && Object.keys(before).length === Object.keys(slice).length && Object.entries(slice).every(([key, cell]) => before[key] === cell);
    result.set(studentId, same ? before : slice);
  }
  return result;
}
