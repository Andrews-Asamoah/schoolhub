import { z } from "zod";

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const HEALTH_CONDITION_KINDS = ["ALLERGY", "CONDITION", "MEDICATION", "DIETARY"] as const;
export const HEALTH_SEVERITIES = ["MILD", "MODERATE", "SEVERE"] as const;
export const SICKBAY_OUTCOMES = ["RETURNED_TO_CLASS", "RESTED_IN_SICKBAY", "SENT_HOME", "REFERRED", "EMERGENCY"] as const;
/** A temperature at or above this (°C) is flagged as a fever. */
export const FEVER_C = 38;
export const GUARDIAN_CONTACT_METHODS = ["PHONE", "SMS", "IN_PERSON", "EMAIL"] as const;

export const healthProfileSchema = z.object({
  bloodGroup: z.enum(BLOOD_GROUPS).nullish(),
  physicianName: text(0, 100).nullish(),
  physicianPhone: text(0, 30).nullish(),
  consentFirstAid: z.boolean(),
  consentReferral: z.boolean(),
  notes: text(0, 2000).nullish(),
});
export type HealthProfileInput = z.infer<typeof healthProfileSchema>;

export const healthConditionSchema = z.object({
  kind: z.enum(HEALTH_CONDITION_KINDS),
  name: text(2, 100),
  severity: z.enum(HEALTH_SEVERITIES),
  actionPlan: text(0, 500).nullish(),
  /** Show the condition and its action plan to the pupil's teachers. */
  showToTeachers: z.boolean().default(false),
});
export type HealthConditionInput = z.infer<typeof healthConditionSchema>;

export const updateHealthConditionSchema = z
  .object({
    name: text(2, 100).optional(),
    severity: z.enum(HEALTH_SEVERITIES).optional(),
    actionPlan: text(0, 500).nullish(),
    showToTeachers: z.boolean().optional(),
    /** Ends the condition; it stays in the record as history. */
    end: z.literal(true).optional(),
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), { message: "Nothing to update." });
export type UpdateHealthConditionInput = z.infer<typeof updateHealthConditionSchema>;

const vitals = {
  temperatureC: z.number().min(30).max(45).optional(),
  pulseBpm: z.number().int().min(20).max(250).optional(),
  weightKg: z.number().min(1).max(300).optional(),
};

export const sickbayVisitSchema = z.object({
  studentId: z.string().min(1),
  complaint: text(3, 300),
  symptoms: text(0, 1000).optional(),
  ...vitals,
  visitedAt: z.string().datetime({ offset: true }).optional(),
});
export type SickbayVisitInput = z.infer<typeof sickbayVisitSchema>;

export const updateSickbayVisitSchema = z
  .object({ symptoms: text(0, 1000).optional(), assessment: text(0, 1000).optional(), treatment: text(0, 1000).optional(), ...vitals })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), { message: "Nothing to update." });
export type UpdateSickbayVisitInput = z.infer<typeof updateSickbayVisitSchema>;

export const sickbayMedicationSchema = z.object({
  drugName: text(2, 100),
  dose: text(1, 60),
  route: text(0, 40).optional(),
  /** Required to give a dose despite a recorded allergy or missing first-aid consent. */
  overrideReason: text(10, 500).optional(),
});
export type SickbayMedicationInput = z.infer<typeof sickbayMedicationSchema>;

export const notifyGuardianSchema = z.object({ via: z.enum(GUARDIAN_CONTACT_METHODS) });
export type NotifyGuardianInput = z.infer<typeof notifyGuardianSchema>;

export const closeSickbayVisitSchema = z.object({ outcome: z.enum(SICKBAY_OUTCOMES), followUpOn: dateOnly.optional() });
export type CloseSickbayVisitInput = z.infer<typeof closeSickbayVisitSchema>;

export type SickbayOutcomeValue = (typeof SICKBAY_OUTCOMES)[number];
