import { describe, expect, it } from "vitest";
import { sickbayMedicationSchema, sickbayVisitSchema } from "@schoolhub/shared";
import { allergyConflicts, closeBlock, consentBlock } from "./health-rules.js";

const allergy = (name: string, isActive = true) => ({ kind: "ALLERGY" as const, name, isActive });

describe("allergyConflicts", () => {
  it("matches a drug that contains the allergen as a whole word, in any case", () => {
    expect(allergyConflicts("Penicillin V 250mg", [allergy("Penicillin")])).toEqual(["Penicillin"]);
    expect(allergyConflicts("Brufen (IBUPROFEN)", [allergy("ibuprofen")])).toEqual(["ibuprofen"]);
  });
  it("matches multi-word allergies only when every word is present", () => {
    expect(allergyConflicts("Amoxicillin clavulanate", [allergy("Amoxicillin clavulanate")])).toHaveLength(1);
    expect(allergyConflicts("Amoxicillin", [allergy("Amoxicillin clavulanate")])).toEqual([]);
  });
  it("does not match partial words, other drugs, ended allergies or non-allergies", () => {
    expect(allergyConflicts("Pen VK", [allergy("Penicillin")])).toEqual([]);
    expect(allergyConflicts("Paracetamol", [allergy("Penicillin")])).toEqual([]);
    expect(allergyConflicts("Penicillin", [allergy("Penicillin", false)])).toEqual([]);
    expect(allergyConflicts("Penicillin", [{ kind: "CONDITION", name: "Penicillin", isActive: true }])).toEqual([]);
  });
});

describe("consent and close gates", () => {
  it("treats a missing profile as no consent", () => {
    expect(consentBlock(null)).toMatch(/No guardian consent/);
    expect(consentBlock({ consentFirstAid: false, consentReferral: true })).toMatch(/No guardian consent/);
    expect(consentBlock({ consentFirstAid: true, consentReferral: false })).toBeNull();
  });
  it("requires the guardian to be told before sending home or referring", () => {
    const told = { guardianNotifiedAt: new Date() };
    const notTold = { guardianNotifiedAt: null };
    const consent = { consentFirstAid: true, consentReferral: true };
    expect(closeBlock("SENT_HOME", notTold, consent)).toMatch(/guardian was told/);
    expect(closeBlock("SENT_HOME", told, consent)).toBeNull();
    expect(closeBlock("REFERRED", told, { consentFirstAid: true, consentReferral: false })).toMatch(/consent for referral/);
    expect(closeBlock("REFERRED", told, consent)).toBeNull();
  });
  it("never blocks an emergency and never gates routine outcomes", () => {
    expect(closeBlock("EMERGENCY", { guardianNotifiedAt: null }, null)).toBeNull();
    expect(closeBlock("RETURNED_TO_CLASS", { guardianNotifiedAt: null }, null)).toBeNull();
    expect(closeBlock("RESTED_IN_SICKBAY", { guardianNotifiedAt: null }, null)).toBeNull();
  });
});

describe("input schemas", () => {
  it("rejects implausible vitals", () => {
    const base = { studentId: "s", complaint: "Headache" };
    expect(sickbayVisitSchema.safeParse({ ...base, temperatureC: 38.2, pulseBpm: 90 }).success).toBe(true);
    expect(sickbayVisitSchema.safeParse({ ...base, temperatureC: 380 }).success).toBe(false);
    expect(sickbayVisitSchema.safeParse({ ...base, pulseBpm: 5 }).success).toBe(false);
  });
  it("requires a real reason when overriding a medication safety check", () => {
    expect(sickbayMedicationSchema.safeParse({ drugName: "Paracetamol", dose: "500mg", overrideReason: "ok" }).success).toBe(false);
    expect(sickbayMedicationSchema.safeParse({ drugName: "Paracetamol", dose: "500mg", overrideReason: "Guardian consented by phone" }).success).toBe(true);
  });
});
