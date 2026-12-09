import type { PromotionCheckStatus, PromotionOutcome, PromotionRuleCheck, PromotionRuleConfig } from "@schoolhub/shared";

/**
 * Pure promotion-rule evaluation. It reads no database and applies no hidden defaults: every
 * threshold comes from the school's rule set, and every outcome carries the checks behind it.
 */
export interface SubjectEvidence {
  subjectId: string;
  name: string;
  isCompulsory: boolean;
  /** The pupil's percentage for the evidence period, or null when no usable result exists. */
  percentage: number | null;
}

export interface StudentEvidence {
  studentId: string;
  subjects: SubjectEvidence[];
  /** Calendar-based attendance rate, or null when it cannot be determined. */
  attendanceRate: number | null;
  isGraduatingClass: boolean;
  /** Whether a valid destination class exists for a promotion from this pupil's class. */
  hasPromotionDestination: boolean;
}

export interface Evaluation {
  outcome: PromotionOutcome;
  checks: PromotionRuleCheck[];
  reasons: string[];
  average: number | null;
  failedSubjects: string[];
  missingSubjects: string[];
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const fmt = (value: number) => String(round1(value));
const names = (subjects: { name: string }[]) => subjects.map((subject) => subject.name).join(", ");

export function isCoreSubject(config: PromotionRuleConfig, subject: Pick<SubjectEvidence, "subjectId" | "isCompulsory">): boolean {
  return config.coreSubjects.source === "COMPULSORY_SUBJECTS"
    ? subject.isCompulsory
    : config.coreSubjects.subjectIds.includes(subject.subjectId);
}

/** How a rule is judged: strictly, and again with the borderline margin in the pupil's favour. */
interface Tally {
  failed: SubjectEvidence[];
  failedCore: SubjectEvidence[];
  average: number | null;
}

function tally(config: PromotionRuleConfig, subjects: SubjectEvidence[], leniency: number): Tally {
  const failed: SubjectEvidence[] = [];
  const values: number[] = [];
  for (const subject of subjects) {
    if (subject.percentage === null) {
      if (config.missingResults === "TREAT_AS_FAIL") {
        failed.push(subject);
        values.push(0);
      }
      continue;
    }
    values.push(subject.percentage);
    if (subject.percentage + leniency < config.passMark) failed.push(subject);
  }
  return {
    failed,
    failedCore: failed.filter((subject) => isCoreSubject(config, subject)),
    average: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
  };
}

function status(strictPass: boolean, lenientPass: boolean): PromotionCheckStatus {
  return strictPass ? "PASS" : lenientPass ? "BORDERLINE" : "FAIL";
}

export function evaluateStudent(config: PromotionRuleConfig, evidence: StudentEvidence): Evaluation {
  const { subjects } = evidence;
  const missing = subjects.filter((subject) => subject.percentage === null);
  const strict = tally(config, subjects, 0);
  const lenient = tally(config, subjects, config.borderlineMargin);
  const checks: PromotionRuleCheck[] = [];

  // Evidence completeness: without results we cannot decide silently.
  if (!subjects.length) {
    checks.push({ code: "SUBJECT_RESULTS", label: "Subject results", status: "NO_DATA", detail: "The pupil's class has no subjects configured." });
  } else if (missing.length && config.missingResults === "REVIEW") {
    checks.push({ code: "SUBJECT_RESULTS", label: "Subject results", status: "NO_DATA", detail: `No submitted result for ${names(missing)}.` });
  } else if (missing.length) {
    // TREAT_AS_FAIL: the missing subjects are counted as failed (0%) by the checks below.
  } else {
    checks.push({ code: "SUBJECT_RESULTS", label: "Subject results", status: "PASS", detail: `Results found for all ${subjects.length} subjects.` });
  }

  const scored = subjects.length - missing.length;
  const passedCount = scored - strict.failed.filter((subject) => subject.percentage !== null).length;

  // Core subjects.
  const coreFailed = strict.failedCore;
  checks.push({
    code: "CORE_SUBJECTS",
    label: "Core subjects",
    status: status(coreFailed.length <= config.coreSubjects.maxFailures, lenient.failedCore.length <= config.coreSubjects.maxFailures),
    detail: coreFailed.length
      ? `Failed ${coreFailed.length} core subject(s): ${names(coreFailed)} (at most ${config.coreSubjects.maxFailures} allowed; pass mark ${fmt(config.passMark)}%).`
      : `No core subject failed (pass mark ${fmt(config.passMark)}%).`,
  });

  // Total failures.
  if (config.maxTotalFailures !== null) {
    checks.push({
      code: "TOTAL_FAILURES",
      label: "Total failures",
      status: status(strict.failed.length <= config.maxTotalFailures, lenient.failed.length <= config.maxTotalFailures),
      detail: `Passed ${passedCount} of ${subjects.length} subjects; ${strict.failed.length} failed (at most ${config.maxTotalFailures} allowed).`,
    });
  }

  // Overall average.
  if (config.minOverallAverage !== null) {
    if (strict.average === null) {
      checks.push({ code: "AVERAGE", label: "Overall average", status: "NO_DATA", detail: "No results to average." });
    } else {
      checks.push({
        code: "AVERAGE",
        label: "Overall average",
        status: status(
          strict.average >= config.minOverallAverage,
          strict.average + config.borderlineMargin >= config.minOverallAverage,
        ),
        detail: `Average ${fmt(strict.average)}% (minimum ${fmt(config.minOverallAverage)}%).`,
      });
    }
  }

  // Attendance.
  if (config.minAttendanceRate !== null) {
    if (evidence.attendanceRate === null) {
      checks.push({
        code: "ATTENDANCE",
        label: "Attendance",
        status: "NO_DATA",
        detail: "Attendance cannot be determined (incomplete registers or calendar policy not active).",
      });
    } else {
      checks.push({
        code: "ATTENDANCE",
        label: "Attendance",
        status: status(
          evidence.attendanceRate >= config.minAttendanceRate,
          evidence.attendanceRate + config.borderlineMargin >= config.minAttendanceRate,
        ),
        detail: `Attendance ${fmt(evidence.attendanceRate)}% (minimum ${fmt(config.minAttendanceRate)}%).`,
      });
    }
  }

  const base = {
    checks,
    average: strict.average === null ? null : round1(strict.average),
    failedSubjects: strict.failed.filter((subject) => subject.percentage !== null).map((subject) => subject.name),
    missingSubjects: missing.map((subject) => subject.name),
  };
  const decided = (outcome: PromotionOutcome, why: string[]): Evaluation => ({ ...base, outcome, reasons: why, });

  const noData = checks.filter((check) => check.status === "NO_DATA");
  if (noData.length) return decided("REVIEW", [...noData.map((check) => check.detail), "A person must decide: the evidence is incomplete."]);

  const failing = checks.filter((check) => check.status === "FAIL");
  const borderline = checks.filter((check) => check.status === "BORDERLINE");

  if (!failing.length && !borderline.length) {
    const summary = checks.filter((check) => check.code !== "SUBJECT_RESULTS").map((check) => check.detail);
    if (evidence.isGraduatingClass) return decided("GRADUATE", ["Meets every rule in a graduating class.", ...summary]);
    if (!evidence.hasPromotionDestination) {
      checks.push({
        code: "DESTINATION",
        label: "Destination class",
        status: "FAIL",
        detail: "Meets the rules, but the class has no valid next class for the target year.",
      });
      return decided("REVIEW", ["Meets every rule, but no destination class is configured for the target year.", ...summary]);
    }
    return decided("PROMOTE", ["Meets every rule.", ...summary]);
  }

  if (!failing.length) {
    return decided("REVIEW", [
      `Within ${fmt(config.borderlineMargin)} points of a threshold: ${borderline.map((check) => check.detail).join(" ")}`,
      "A person must decide.",
    ]);
  }

  const why = failing.map((check) => check.detail);
  return decided(config.failureOutcome, config.failureOutcome === "REPEAT" ? ["Does not meet the rules.", ...why] : [...why, "Sent for review by the rules."]);
}

/** Maps a recommendation to the rollover workflow's action; REVIEW has none. */
export function rolloverActionFor(outcome: PromotionOutcome): "PROMOTED" | "REPEATED" | "GRADUATED" | null {
  return outcome === "PROMOTE" ? "PROMOTED" : outcome === "REPEAT" ? "REPEATED" : outcome === "GRADUATE" ? "GRADUATED" : null;
}
