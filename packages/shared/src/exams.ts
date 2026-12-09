import { z } from "zod";

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
/** 24-hour "HH:mm". Same-format strings compare correctly as text. */
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:mm");

export const EXAM_KINDS = ["MID_TERM", "END_OF_TERM", "MOCK", "OTHER"] as const;
export const INVIGILATOR_ROLES = ["CHIEF", "INVIGILATOR", "RELIEF"] as const;

export const examScheduleSchema = z
  .object({
    academicYearId: z.string().min(1),
    termId: z.string().min(1),
    name: text(3, 100),
    kind: z.enum(EXAM_KINDS),
    startDate: dateOnly,
    endDate: dateOnly,
    candidatesPerInvigilator: z.number().int().min(1).max(500).default(30),
  })
  .refine((value) => value.endDate >= value.startDate, { path: ["endDate"], message: "The end date cannot be before the start date." });
export type ExamScheduleInput = z.infer<typeof examScheduleSchema>;

export const updateExamScheduleSchema = z
  .object({
    name: text(3, 100).optional(),
    kind: z.enum(EXAM_KINDS).optional(),
    startDate: dateOnly.optional(),
    endDate: dateOnly.optional(),
    candidatesPerInvigilator: z.number().int().min(1).max(500).optional(),
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), { message: "Nothing to update." });
export type UpdateExamScheduleInput = z.infer<typeof updateExamScheduleSchema>;

const sessionFields = {
  date: dateOnly,
  startTime: clock,
  endTime: clock,
  subjectId: z.string().min(1),
  classIds: z.array(z.string().min(1)).min(1).max(30),
  venueId: z.string().min(1).nullish(),
  paperName: text(0, 100).nullish(),
  instructions: text(0, 1000).nullish(),
};

export const examSessionSchema = z.object(sessionFields).superRefine((value, ctx) => {
  if (value.endTime <= value.startTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "The paper must end after it starts." });
  if (new Set(value.classIds).size !== value.classIds.length) ctx.addIssue({ code: "custom", path: ["classIds"], message: "List each class once." });
});
export type ExamSessionInput = z.infer<typeof examSessionSchema>;

export const updateExamSessionSchema = z
  .object({
    date: dateOnly.optional(),
    startTime: clock.optional(),
    endTime: clock.optional(),
    subjectId: sessionFields.subjectId.optional(),
    classIds: sessionFields.classIds.optional(),
    venueId: sessionFields.venueId,
    paperName: sessionFields.paperName,
    instructions: sessionFields.instructions,
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), { message: "Nothing to update." })
  .refine((value) => !value.startTime || !value.endTime || value.endTime > value.startTime, { path: ["endTime"], message: "The paper must end after it starts." });
export type UpdateExamSessionInput = z.infer<typeof updateExamSessionSchema>;

/** Replaces a paper's whole invigilator roster. */
export const invigilatorRosterSchema = z
  .object({
    invigilators: z.array(z.object({ teacherId: z.string().min(1), role: z.enum(INVIGILATOR_ROLES) })).max(40),
  })
  .superRefine((value, ctx) => {
    const ids = value.invigilators.map((row) => row.teacherId);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", path: ["invigilators"], message: "List each teacher once." });
    if (value.invigilators.filter((row) => row.role === "CHIEF").length > 1) ctx.addIssue({ code: "custom", path: ["invigilators"], message: "A paper has one chief invigilator." });
  });
export type InvigilatorRosterInput = z.infer<typeof invigilatorRosterSchema>;

export type ExamIssueKind = "CLASS_CLASH" | "VENUE_CLASH" | "TEACHER_CLASH" | "NO_VENUE" | "VENUE_OVER_CAPACITY" | "VENUE_CAPACITY_UNKNOWN" | "UNDER_STAFFED" | "NO_CHIEF" | "NO_CANDIDATES";
export interface ExamIssue {
  kind: ExamIssueKind;
  /** BLOCKING issues stop publication; WARNINGs are shown but do not. */
  severity: "BLOCKING" | "WARNING";
  sessionIds: string[];
  detail: string;
}
