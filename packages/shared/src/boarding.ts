import { z } from "zod";

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const DORMITORY_GENDERS = ["BOYS", "GIRLS", "MIXED"] as const;
export const EXEAT_TYPES = ["EXEAT", "WEEKEND_LEAVE", "MEDICAL", "OTHER"] as const;
export const ROLL_CALL_SESSIONS = ["MORNING", "EVENING", "NIGHT"] as const;
export const ROLL_CALL_STATUSES = ["PRESENT", "ABSENT", "ON_EXEAT", "SICKBAY"] as const;

export const dormitorySchema = z.object({
  name: text(2, 60),
  gender: z.enum(DORMITORY_GENDERS),
  capacity: z.number().int().min(1).max(2000),
  wardenTeacherId: z.string().min(1).nullish(),
  notes: text(0, 500).nullish(),
});
export type DormitoryInput = z.infer<typeof dormitorySchema>;

export const updateDormitorySchema = dormitorySchema.partial().extend({ isActive: z.boolean().optional() }).refine(
  (value) => Object.values(value).some((entry) => entry !== undefined),
  { message: "Nothing to update." },
);
export type UpdateDormitoryInput = z.infer<typeof updateDormitorySchema>;

/** A boarder needs a dormitory; a day pupil must not have one. */
export const placementSchema = z
  .object({
    studentId: z.string().min(1),
    type: z.enum(["BOARDER", "DAY"]),
    dormitoryId: z.string().min(1).nullish(),
    bedLabel: text(1, 20).nullish(),
    effectiveFrom: dateOnly,
    notes: text(0, 500).nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.type === "BOARDER" && !value.dormitoryId) ctx.addIssue({ code: "custom", path: ["dormitoryId"], message: "Choose a dormitory for a boarder." });
    if (value.type === "DAY" && (value.dormitoryId || value.bedLabel)) ctx.addIssue({ code: "custom", path: ["dormitoryId"], message: "A day pupil has no dormitory or bed." });
  });
export type PlacementInput = z.infer<typeof placementSchema>;

export const endPlacementSchema = z.object({ effectiveTo: dateOnly });
export type EndPlacementInput = z.infer<typeof endPlacementSchema>;

export const MAX_EXEAT_DAYS = 60;
export const exeatRequestSchema = z
  .object({
    studentId: z.string().min(1),
    type: z.enum(EXEAT_TYPES),
    reason: text(5, 500),
    departAt: z.string().datetime({ offset: true }),
    expectedReturnAt: z.string().datetime({ offset: true }),
  })
  .superRefine((value, ctx) => {
    const depart = Date.parse(value.departAt);
    const back = Date.parse(value.expectedReturnAt);
    if (back <= depart) ctx.addIssue({ code: "custom", path: ["expectedReturnAt"], message: "The return must be after departure." });
    else if (back - depart > MAX_EXEAT_DAYS * 86_400_000) ctx.addIssue({ code: "custom", path: ["expectedReturnAt"], message: `An exeat cannot exceed ${MAX_EXEAT_DAYS} days.` });
  });
export type ExeatRequestInput = z.infer<typeof exeatRequestSchema>;

export const decideExeatSchema = z
  .object({ approve: z.boolean(), note: text(0, 500).optional() })
  .refine((value) => value.approve || (value.note?.length ?? 0) >= 5, { path: ["note"], message: "Give a reason when rejecting." });
export type DecideExeatInput = z.infer<typeof decideExeatSchema>;

export const signOutExeatSchema = z.object({
  guardianConfirmed: z.literal(true, { error: "Confirm the guardian has agreed before signing the pupil out." }),
  escortName: text(2, 100).optional(),
  escortPhone: text(5, 30).optional(),
});
export type SignOutExeatInput = z.infer<typeof signOutExeatSchema>;

export const returnExeatSchema = z.object({ note: text(0, 500).optional() });
export type ReturnExeatInput = z.infer<typeof returnExeatSchema>;

export const cancelExeatSchema = z.object({ reason: text(5, 500) });
export type CancelExeatInput = z.infer<typeof cancelExeatSchema>;

export const rollCallSchema = z.object({
  dormitoryId: z.string().min(1),
  date: dateOnly,
  session: z.enum(ROLL_CALL_SESSIONS),
  notes: text(0, 500).optional(),
  entries: z
    .array(z.object({ studentId: z.string().min(1), status: z.enum(ROLL_CALL_STATUSES), note: text(0, 300).optional() }))
    .min(1)
    .max(2000),
});
export type RollCallInput = z.infer<typeof rollCallSchema>;

export const rollCallSheetQuerySchema = z.object({
  dormitoryId: z.string().min(1),
  date: dateOnly,
  session: z.enum(ROLL_CALL_SESSIONS),
});
export type RollCallSheetQuery = z.infer<typeof rollCallSheetQuerySchema>;

export type ExeatStatusValue = "REQUESTED" | "APPROVED" | "REJECTED" | "SIGNED_OUT" | "RETURNED" | "CANCELLED";
