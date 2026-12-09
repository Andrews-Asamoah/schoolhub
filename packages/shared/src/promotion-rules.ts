import { z } from "zod";

/**
 * School-defined promotion rules. Nothing here is a built-in pass mark: a school decides every
 * threshold, activates one version, and each recommendation records the exact version used.
 */
const percent = z.number().min(0).max(100);
const count = z.number().int().min(0).max(60);

export const promotionRuleConfigSchema = z
  .object({
    /** Which results count: the final term only, or the mean of every term of the year with results. */
    evidenceTerms: z.enum(["FINAL_TERM", "YEAR_AVERAGE"]),
    /** A subject at or above this percentage is passed. */
    passMark: percent,
    /** The pupil's mean across subjects must reach this (null = no average rule). */
    minOverallAverage: percent.nullable(),
    coreSubjects: z.object({
      /** Core = the class's compulsory subjects, or an explicit list. */
      source: z.enum(["COMPULSORY_SUBJECTS", "SELECTED_SUBJECTS"]),
      subjectIds: z.array(z.string().min(1)).max(60),
      /** The most core subjects a pupil may fail and still progress. */
      maxFailures: count,
    }),
    /** The most subjects of any kind a pupil may fail (null = no limit). */
    maxTotalFailures: count.nullable(),
    /** Minimum calendar-based attendance rate (null = no attendance rule). */
    minAttendanceRate: percent.nullable(),
    /** A pupil this close to failing a threshold is sent for human review rather than decided. */
    borderlineMargin: z.number().min(0).max(20),
    /** A subject with no submitted result: ask a human, or count it as a failure. */
    missingResults: z.enum(["REVIEW", "TREAT_AS_FAIL"]),
    /** What a pupil who clearly does not meet the rules becomes. */
    failureOutcome: z.enum(["REPEAT", "REVIEW"]),
  })
  .superRefine((config, ctx) => {
    const { source, subjectIds } = config.coreSubjects;
    if (source === "SELECTED_SUBJECTS" && subjectIds.length === 0) {
      ctx.addIssue({ code: "custom", path: ["coreSubjects", "subjectIds"], message: "Choose at least one core subject." });
    }
    if (source === "COMPULSORY_SUBJECTS" && subjectIds.length > 0) {
      ctx.addIssue({ code: "custom", path: ["coreSubjects", "subjectIds"], message: "Remove the subject list or switch to selected subjects." });
    }
    if (new Set(subjectIds).size !== subjectIds.length) {
      ctx.addIssue({ code: "custom", path: ["coreSubjects", "subjectIds"], message: "List each core subject once." });
    }
  });
export type PromotionRuleConfig = z.infer<typeof promotionRuleConfigSchema>;

/** A starting point for the form only; the school must review and adopt every value. */
export const STARTER_PROMOTION_RULE_CONFIG: PromotionRuleConfig = {
  evidenceTerms: "FINAL_TERM",
  passMark: 50,
  minOverallAverage: 50,
  coreSubjects: { source: "COMPULSORY_SUBJECTS", subjectIds: [], maxFailures: 0 },
  maxTotalFailures: null,
  minAttendanceRate: null,
  borderlineMargin: 2,
  missingResults: "REVIEW",
  failureOutcome: "REVIEW",
};

const ruleName = z.string().trim().min(3).max(100);
const ruleDescription = z.string().trim().max(1000);

export const createPromotionRuleSetSchema = z.object({
  name: ruleName,
  description: ruleDescription.optional(),
  config: promotionRuleConfigSchema,
});
export type CreatePromotionRuleSetInput = z.infer<typeof createPromotionRuleSetSchema>;

export const updatePromotionRuleSetSchema = z
  .object({ name: ruleName.optional(), description: ruleDescription.nullish(), config: promotionRuleConfigSchema.optional() })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), { message: "Nothing to update." });
export type UpdatePromotionRuleSetInput = z.infer<typeof updatePromotionRuleSetSchema>;

export const promotionDryRunSchema = z.object({
  fromYearId: z.string().min(1),
  fromTermId: z.string().min(1),
  toYearId: z.string().min(1),
});
export type PromotionDryRunInput = z.infer<typeof promotionDryRunSchema>;

export type PromotionOutcome = "PROMOTE" | "GRADUATE" | "REPEAT" | "REVIEW";
export type PromotionCheckStatus = "PASS" | "FAIL" | "BORDERLINE" | "NO_DATA";

export interface PromotionRuleCheck {
  code: "SUBJECT_RESULTS" | "CORE_SUBJECTS" | "TOTAL_FAILURES" | "AVERAGE" | "ATTENDANCE" | "DESTINATION";
  label: string;
  status: PromotionCheckStatus;
  detail: string;
}

export interface PromotionRecommendation {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  classId: string;
  className: string;
  outcome: PromotionOutcome;
  /** Where the pupil would go for PROMOTE/REPEAT, when one can be determined. */
  suggestedToClassId: string | null;
  average: number | null;
  attendanceRate: number | null;
  failedSubjects: string[];
  missingSubjects: string[];
  checks: PromotionRuleCheck[];
  /** Plain-language reasons, ready to use as the reviewed decision's reason. */
  reasons: string[];
}

export interface PromotionRunSummary {
  total: number;
  byOutcome: Record<PromotionOutcome, number>;
  /** Pupils whose recommendation needs a person: REVIEW outcomes. */
  needsReview: number;
}
