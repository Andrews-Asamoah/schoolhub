import { describe, expect, it } from "vitest";
import { STARTER_PROMOTION_RULE_CONFIG, promotionRuleConfigSchema, type PromotionRuleConfig } from "@schoolhub/shared";
import { evaluateStudent, isCoreSubject, rolloverActionFor, type StudentEvidence, type SubjectEvidence } from "./promotion-rules.js";

const config = (patch: Partial<PromotionRuleConfig> = {}): PromotionRuleConfig => ({
  ...STARTER_PROMOTION_RULE_CONFIG,
  passMark: 50,
  minOverallAverage: 50,
  borderlineMargin: 2,
  ...patch,
});

const subject = (name: string, percentage: number | null, isCompulsory = true): SubjectEvidence => ({
  subjectId: name.toLowerCase(),
  name,
  isCompulsory,
  percentage,
});

const evidence = (subjects: SubjectEvidence[], patch: Partial<StudentEvidence> = {}): StudentEvidence => ({
  studentId: "s1",
  subjects,
  attendanceRate: 95,
  isGraduatingClass: false,
  hasPromotionDestination: true,
  ...patch,
});

describe("evaluateStudent outcomes", () => {
  it("promotes a pupil who meets every rule and explains why", () => {
    const result = evaluateStudent(config(), evidence([subject("Maths", 70), subject("English", 62)]));
    expect(result.outcome).toBe("PROMOTE");
    expect(result.average).toBe(66);
    expect(result.reasons.join(" ")).toMatch(/Meets every rule/);
    expect(result.checks.every((check) => check.status === "PASS")).toBe(true);
  });

  it("graduates a pupil from a graduating class instead of promoting", () => {
    expect(evaluateStudent(config(), evidence([subject("Maths", 70)], { isGraduatingClass: true })).outcome).toBe("GRADUATE");
  });

  it("sends a passing pupil to review when no destination class exists", () => {
    const result = evaluateStudent(config(), evidence([subject("Maths", 70)], { hasPromotionDestination: false }));
    expect(result.outcome).toBe("REVIEW");
    expect(result.checks.at(-1)).toMatchObject({ code: "DESTINATION", status: "FAIL" });
  });

  it("applies the failure outcome the school chose", () => {
    const failing = evidence([subject("Maths", 30), subject("English", 35)]);
    expect(evaluateStudent(config({ failureOutcome: "REPEAT" }), failing).outcome).toBe("REPEAT");
    expect(evaluateStudent(config({ failureOutcome: "REVIEW" }), failing).outcome).toBe("REVIEW");
  });

  it("is strict at the pass mark: exactly the mark passes", () => {
    expect(evaluateStudent(config({ minOverallAverage: null }), evidence([subject("Maths", 50)])).outcome).toBe("PROMOTE");
  });
});

describe("evaluateStudent thresholds", () => {
  it("fails core subjects beyond the allowed count, naming them", () => {
    const result = evaluateStudent(
      config({ failureOutcome: "REPEAT", minOverallAverage: null }),
      evidence([subject("Maths", 40), subject("English", 80), subject("Art", 30, false)]),
    );
    expect(result.outcome).toBe("REPEAT");
    expect(result.failedSubjects).toEqual(["Maths", "Art"]);
    expect(result.checks.find((c) => c.code === "CORE_SUBJECTS")).toMatchObject({ status: "FAIL" });
  });

  it("lets a pupil fail a non-core subject when the core rule allows it", () => {
    const result = evaluateStudent(config({ minOverallAverage: null }), evidence([subject("Maths", 80), subject("Art", 20, false)]));
    expect(result.outcome).toBe("PROMOTE");
  });

  it("enforces a total-failure limit", () => {
    const rules = config({ maxTotalFailures: 1, minOverallAverage: null, coreSubjects: { source: "SELECTED_SUBJECTS", subjectIds: ["maths"], maxFailures: 1 }, failureOutcome: "REPEAT" });
    const result = evaluateStudent(rules, evidence([subject("Maths", 80), subject("Art", 20, false), subject("Music", 10, false)]));
    expect(result.outcome).toBe("REPEAT");
    expect(result.checks.find((c) => c.code === "TOTAL_FAILURES")).toMatchObject({ status: "FAIL" });
  });

  it("enforces the overall average", () => {
    const rules = config({ minOverallAverage: 60, passMark: 40, coreSubjects: { source: "COMPULSORY_SUBJECTS", subjectIds: [], maxFailures: 5 }, failureOutcome: "REPEAT" });
    expect(evaluateStudent(rules, evidence([subject("Maths", 45), subject("English", 50)])).outcome).toBe("REPEAT");
  });

  it("applies the attendance rule only when configured", () => {
    const low = evidence([subject("Maths", 80)], { attendanceRate: 60 });
    expect(evaluateStudent(config({ minAttendanceRate: null }), low).outcome).toBe("PROMOTE");
    expect(evaluateStudent(config({ minAttendanceRate: 75, failureOutcome: "REPEAT" }), low).outcome).toBe("REPEAT");
  });

  it("identifies selected core subjects by id and compulsory subjects by flag", () => {
    const optional = subject("Art", 10, false);
    expect(isCoreSubject(config(), optional)).toBe(false);
    expect(isCoreSubject(config({ coreSubjects: { source: "SELECTED_SUBJECTS", subjectIds: ["art"], maxFailures: 0 } }), optional)).toBe(true);
  });
});

describe("evaluateStudent borderline and missing evidence", () => {
  it("sends a near miss to review rather than deciding it", () => {
    const result = evaluateStudent(config({ minOverallAverage: null }), evidence([subject("Maths", 49), subject("English", 90)]));
    expect(result.outcome).toBe("REVIEW");
    expect(result.reasons.join(" ")).toMatch(/Within 2 points/);
    expect(result.checks.find((c) => c.code === "CORE_SUBJECTS")?.status).toBe("BORDERLINE");
  });

  it("does not treat a miss beyond the margin as borderline", () => {
    const result = evaluateStudent(config({ minOverallAverage: null, failureOutcome: "REPEAT" }), evidence([subject("Maths", 47)]));
    expect(result.outcome).toBe("REPEAT");
  });

  it("asks for review when a result is missing and the school chose REVIEW", () => {
    const result = evaluateStudent(config(), evidence([subject("Maths", 90), subject("English", null)]));
    expect(result.outcome).toBe("REVIEW");
    expect(result.missingSubjects).toEqual(["English"]);
  });

  it("counts a missing result as a failed subject when the school chose TREAT_AS_FAIL", () => {
    const rules = config({ missingResults: "TREAT_AS_FAIL", minOverallAverage: null, failureOutcome: "REPEAT" });
    const result = evaluateStudent(rules, evidence([subject("Maths", 90), subject("English", null)]));
    expect(result.outcome).toBe("REPEAT");
    expect(result.missingSubjects).toEqual(["English"]);
  });

  it("never decides silently when attendance is required but unknown", () => {
    const result = evaluateStudent(config({ minAttendanceRate: 80 }), evidence([subject("Maths", 90)], { attendanceRate: null }));
    expect(result.outcome).toBe("REVIEW");
    expect(result.checks.find((c) => c.code === "ATTENDANCE")?.status).toBe("NO_DATA");
  });

  it("sends a pupil with no configured subjects to review", () => {
    expect(evaluateStudent(config(), evidence([])).outcome).toBe("REVIEW");
  });
});

describe("rolloverActionFor and the config schema", () => {
  it("maps outcomes to rollover actions and gives REVIEW none", () => {
    expect(rolloverActionFor("PROMOTE")).toBe("PROMOTED");
    expect(rolloverActionFor("REPEAT")).toBe("REPEATED");
    expect(rolloverActionFor("GRADUATE")).toBe("GRADUATED");
    expect(rolloverActionFor("REVIEW")).toBeNull();
  });

  it("rejects inconsistent core-subject settings", () => {
    const bad = { ...STARTER_PROMOTION_RULE_CONFIG, coreSubjects: { source: "SELECTED_SUBJECTS", subjectIds: [], maxFailures: 0 } };
    expect(promotionRuleConfigSchema.safeParse(bad).success).toBe(false);
    const extra = { ...STARTER_PROMOTION_RULE_CONFIG, coreSubjects: { source: "COMPULSORY_SUBJECTS", subjectIds: ["x"], maxFailures: 0 } };
    expect(promotionRuleConfigSchema.safeParse(extra).success).toBe(false);
    expect(promotionRuleConfigSchema.safeParse(STARTER_PROMOTION_RULE_CONFIG).success).toBe(true);
  });
});
