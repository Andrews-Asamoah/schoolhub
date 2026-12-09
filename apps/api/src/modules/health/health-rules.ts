import type { SickbayOutcomeValue } from "@schoolhub/shared";

/** Pure health rules: safety gates that must behave the same everywhere, tested without a database. */
export interface ConditionLike {
  kind: "ALLERGY" | "CONDITION" | "MEDICATION" | "DIETARY";
  name: string;
  isActive: boolean;
}

const normalise = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Active recorded allergies that match a drug the school is about to give. Matching is on whole
 * words, in either direction, so "Penicillin V 250mg" matches an allergy to "penicillin" and
 * "Brufen (ibuprofen)" matches "Ibuprofen" without "pen" matching "penicillin".
 */
export function allergyConflicts(drugName: string, conditions: ConditionLike[]): string[] {
  const drugWords = new Set(normalise(drugName).split(" ").filter(Boolean));
  return conditions
    .filter((condition) => condition.isActive && condition.kind === "ALLERGY")
    .filter((condition) => {
      const words = normalise(condition.name).split(" ").filter(Boolean);
      return words.length > 0 && words.every((word) => drugWords.has(word));
    })
    .map((condition) => condition.name);
}

export interface ConsentLike {
  consentFirstAid: boolean;
  consentReferral: boolean;
}

/** Why a dose cannot be given without an override: no recorded guardian consent for first aid. */
export function consentBlock(profile: ConsentLike | null | undefined): string | null {
  return profile?.consentFirstAid ? null : "No guardian consent for first aid is recorded for this pupil.";
}

/**
 * Whether a visit may close with this outcome. Sending a pupil home or to care needs the
 * guardian told; a referral also needs recorded consent. An emergency is never blocked.
 */
export function closeBlock(
  outcome: SickbayOutcomeValue,
  visit: { guardianNotifiedAt: Date | null },
  profile: ConsentLike | null | undefined,
): string | null {
  if (outcome === "EMERGENCY") return null;
  if ((outcome === "SENT_HOME" || outcome === "REFERRED") && !visit.guardianNotifiedAt) {
    return "Record that the guardian was told before sending the pupil home or for referral.";
  }
  if (outcome === "REFERRED" && !profile?.consentReferral) return "No guardian consent for referral is recorded. Record consent first, or close as an emergency.";
  return null;
}
