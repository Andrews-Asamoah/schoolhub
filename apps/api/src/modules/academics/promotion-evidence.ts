import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { PromotionRuleConfig } from "@schoolhub/shared";
import { calculateAttendanceRollout, dateString, type AttendanceMark } from "../attendance/attendance-calendar.js";
import { rolloverHash } from "./rollover-hash.js";
import type { StudentEvidence } from "./promotion-rules.js";

/** The same ceiling the rollover workflow enforces. */
export const MAX_PROMOTION_COHORT = 2000;
const REPORTABLE_STATUSES = ["SUBMITTED", "REVIEWED", "FINAL"] as const;

type Db = Prisma.TransactionClient;

export interface EvidenceParams {
  schoolId: string;
  fromYearId: string;
  fromTermId: string;
  toYearId: string;
  evidenceTerms: PromotionRuleConfig["evidenceTerms"];
}

export interface CollectedStudent {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  classId: string;
  className: string;
  promoteToClassId: string | null;
  repeatToClassId: string | null;
  evidence: StudentEvidence;
}

export interface CollectedEvidence {
  /** Binds the exact results, attendance and class set-up the recommendations were computed from. */
  inputHash: string;
  students: CollectedStudent[];
  classes: { id: string; name: string }[];
}

/** Appends to a list in a map without copying it (copying per push is quadratic across a large cohort). */
function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const round2 = (value: number) => Math.round(value * 100) / 100;

interface ClassRow {
  id: string;
  academicYearId: string | null;
  level: string;
  order: number | null;
  isActive: boolean;
  nextPromotionClassId: string | null;
}

/** A class can receive pupils in the target year when it is active and shared or belongs to that year. */
const receivesInYear = (row: ClassRow | undefined, toYearId: string) =>
  Boolean(row && row.isActive && (row.academicYearId === null || row.academicYearId === toYearId));

function repeatDestination(source: ClassRow, classes: ClassRow[], toYearId: string): string | null {
  if (source.academicYearId === null) return receivesInYear(source, toYearId) ? source.id : null;
  const candidates = classes.filter((row) => receivesInYear(row, toYearId) && row.level === source.level && row.order === source.order);
  return candidates.length === 1 ? candidates[0]!.id : null;
}

/** Calendar-based attendance rate for each pupil in one term, from a few bulk queries. */
async function termAttendanceRates(
  db: Db,
  schoolId: string,
  term: { id: string; startDate: Date; endDate: Date; instructionalWeekdays: number[] },
  activeFrom: Date | null,
  pupils: { studentId: string; admissionDate: Date; enrollment: { status: string; effectiveFrom: Date | null; effectiveTo: Date | null } | null }[],
): Promise<Map<string, number | null>> {
  const rates = new Map<string, number | null>(pupils.map((pupil) => [pupil.studentId, null]));
  if (!activeFrom) return rates;
  const ids = pupils.filter((pupil) => pupil.enrollment).map((pupil) => pupil.studentId);
  if (!ids.length) return rates;
  const [days, exclusions, rows] = await Promise.all([
    db.academicCalendarDay.findMany({ where: { schoolId, termId: term.id }, select: { date: true, isInstructional: true } }),
    db.studentAttendanceExclusion.findMany({ where: { schoolId, termId: term.id, studentId: { in: ids } }, select: { studentId: true, date: true } }),
    db.attendance.findMany({
      where: { studentId: { in: ids }, date: { gte: term.startDate, lte: term.endDate } },
      select: { studentId: true, date: true, status: true },
    }),
  ]);
  const overrides = days.map((row) => ({ date: dateString(row.date), isInstructional: row.isInstructional }));
  const excludedByStudent = new Map<string, string[]>();
  for (const row of exclusions) pushTo(excludedByStudent, row.studentId, dateString(row.date));
  const marksByStudent = new Map<string, { date: string; status: AttendanceMark }[]>();
  for (const row of rows) pushTo(marksByStudent, row.studentId, { date: dateString(row.date), status: row.status as AttendanceMark });
  const asOf = dateString(new Date());
  for (const pupil of pupils) {
    const enrollment = pupil.enrollment;
    if (!enrollment) continue;
    // A withdrawal, transfer or suspension without an effective end date cannot give a trustworthy rate.
    if (["WITHDRAWN", "TRANSFERRED", "SUSPENDED"].includes(enrollment.status) && !enrollment.effectiveTo) continue;
    const start = [dateString(term.startDate), dateString(pupil.admissionDate), ...(enrollment.effectiveFrom ? [dateString(enrollment.effectiveFrom)] : [])].sort().at(-1)!;
    const end = [dateString(term.endDate), ...(enrollment.effectiveTo ? [dateString(enrollment.effectiveTo)] : [])].sort()[0]!;
    try {
      const outcome = calculateAttendanceRollout({
        start, end, asOf, weekdays: term.instructionalWeekdays, activeFrom: dateString(activeFrom), overrides,
        excludedDates: excludedByStudent.get(pupil.studentId) ?? [],
        records: marksByStudent.get(pupil.studentId) ?? [],
      });
      rates.set(pupil.studentId, outcome.attendanceRate);
    } catch {
      rates.set(pupil.studentId, null); // an invalid calendar/register is "unknown", never a guess
    }
  }
  return rates;
}

export async function collectPromotionEvidence(db: Db, params: EvidenceParams): Promise<CollectedEvidence> {
  const { schoolId, fromYearId, fromTermId, toYearId } = params;
  const [fromYear, toYear] = await Promise.all([
    db.academicYear.findFirst({ where: { id: fromYearId, schoolId }, include: { terms: { orderBy: { startDate: "asc" } } } }),
    db.academicYear.findFirst({ where: { id: toYearId, schoolId }, select: { id: true, startDate: true } }),
  ]);
  if (!fromYear) throw new NotFoundException("Source academic year not found.");
  if (!toYear) throw new NotFoundException("Target academic year not found.");
  if (toYear.id === fromYear.id || toYear.startDate <= fromYear.endDate) {
    throw new BadRequestException("The target must be a later, non-overlapping academic year.");
  }
  if (fromYear.terms.at(-1)?.id !== fromTermId) throw new BadRequestException("Use the final term of the source year.");

  const cohort = await db.enrollment.findMany({
    where: {
      academicYearId: fromYearId, termId: fromTermId, status: { in: ["ACTIVE", "COMPLETED"] },
      student: { schoolId, status: "ACTIVE", deletedAt: null },
    },
    select: {
      studentId: true, classId: true, status: true, effectiveFrom: true, effectiveTo: true,
      student: { select: { admissionNumber: true, admissionDate: true, profile: { select: { firstName: true, lastName: true } } } },
      class: { select: { name: true, isGraduatingClass: true } },
    },
    orderBy: { studentId: "asc" },
    take: MAX_PROMOTION_COHORT + 1,
  });
  if (cohort.length > MAX_PROMOTION_COHORT) {
    throw new ConflictException(`A rule run supports at most ${MAX_PROMOTION_COHORT} pupils; this cohort is larger.`);
  }

  const ids = cohort.map((row) => row.studentId);
  const classIds = [...new Set(cohort.map((row) => row.classId))];
  const evidenceTerms = params.evidenceTerms === "FINAL_TERM" ? fromYear.terms.filter((term) => term.id === fromTermId) : fromYear.terms;
  const termIds = evidenceTerms.map((term) => term.id);

  const [classes, classSubjects, scores, school] = await Promise.all([
    db.class.findMany({
      where: { schoolId, deletedAt: null },
      select: { id: true, name: true, academicYearId: true, level: true, order: true, isActive: true, nextPromotionClassId: true },
    }),
    db.classSubject.findMany({
      where: { classId: { in: classIds }, subject: { schoolId, deletedAt: null, isActive: true } },
      select: { classId: true, subjectId: true, isCompulsory: true, subject: { select: { name: true } } },
      orderBy: [{ classId: "asc" }, { subjectId: "asc" }],
    }),
    db.assessmentScore.findMany({
      where: { studentId: { in: ids }, termId: { in: termIds }, status: { in: [...REPORTABLE_STATUSES] }, template: { category: "TERMLY" } },
      select: { studentId: true, subjectId: true, termId: true, percentage: true },
    }),
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { attendancePolicyActiveFrom: true } }),
  ]);

  // One usable result per pupil, subject and term. Two results for the same slot are ambiguous, so
  // neither is used and the subject is treated as having no result.
  const slots = new Map<string, number[]>();
  for (const row of scores) {
    const key = `${row.studentId}|${row.subjectId}|${row.termId}`;
    pushTo(slots, key, Number(row.percentage));
  }
  const resultFor = (studentId: string, subjectId: string): number | null => {
    const perTerm = termIds.flatMap((termId) => {
      const values = slots.get(`${studentId}|${subjectId}|${termId}`);
      return values?.length === 1 ? [values[0]!] : [];
    });
    const value = mean(perTerm);
    return value === null ? null : round2(value);
  };

  // Attendance for each evidence term, then averaged over the terms that have a rate.
  const ratesByTerm: Map<string, number | null>[] = [];
  const termRows = fromYear.terms.filter((term) => termIds.includes(term.id));
  const enrollmentsByTerm = await db.enrollment.findMany({
    where: { studentId: { in: ids }, termId: { in: termIds } },
    select: { studentId: true, termId: true, status: true, effectiveFrom: true, effectiveTo: true },
  });
  const enrollmentByPupilTerm = new Map(enrollmentsByTerm.map((item) => [`${item.studentId}|${item.termId}`, item]));
  for (const term of termRows) {
    const pupils = cohort.map((row) => ({
      studentId: row.studentId,
      admissionDate: row.student.admissionDate,
      enrollment: enrollmentByPupilTerm.get(`${row.studentId}|${term.id}`) ?? null,
    }));
    ratesByTerm.push(await termAttendanceRates(db, schoolId, term, school.attendancePolicyActiveFrom, pupils));
  }

  const classRows: ClassRow[] = classes;
  const classById = new Map(classRows.map((row) => [row.id, row]));
  const subjectsByClass = new Map<string, typeof classSubjects>();
  for (const row of classSubjects) pushTo(subjectsByClass, row.classId, row);

  const students: CollectedStudent[] = cohort.map((row) => {
    const sourceClass = classById.get(row.classId)!;
    const promoteTo = sourceClass.nextPromotionClassId && receivesInYear(classById.get(sourceClass.nextPromotionClassId), toYearId)
      ? sourceClass.nextPromotionClassId : null;
    const repeatTo = repeatDestination(sourceClass, classRows, toYearId);
    const perTerm = ratesByTerm.map((rates) => rates.get(row.studentId) ?? null);
    const usable = perTerm.filter((rate): rate is number => rate !== null);
    // Every evidence term must have a rate: a partial year would silently inflate attendance.
    const attendanceRate = usable.length === perTerm.length && usable.length > 0 ? round2(mean(usable)!) : null;
    const { firstName, lastName } = row.student.profile;
    return {
      studentId: row.studentId,
      studentName: `${firstName} ${lastName}`.trim(),
      admissionNumber: row.student.admissionNumber ?? "",
      classId: row.classId,
      className: row.class.name,
      promoteToClassId: promoteTo,
      repeatToClassId: repeatTo,
      evidence: {
        studentId: row.studentId,
        subjects: (subjectsByClass.get(row.classId) ?? []).map((subject) => ({
          subjectId: subject.subjectId, name: subject.subject.name, isCompulsory: subject.isCompulsory,
          percentage: resultFor(row.studentId, subject.subjectId),
        })),
        attendanceRate,
        isGraduatingClass: row.class.isGraduatingClass,
        hasPromotionDestination: promoteTo !== null,
      },
    };
  });

  const inputHash = rolloverHash({
    evidenceTerms: params.evidenceTerms,
    termIds,
    students: students.map((student) => ({
      studentId: student.studentId, classId: student.classId,
      promoteTo: student.promoteToClassId, repeatTo: student.repeatToClassId,
      evidence: student.evidence,
    })),
  });
  return { inputHash, students, classes: classes.map(({ id, name }) => ({ id, name })) };
}
