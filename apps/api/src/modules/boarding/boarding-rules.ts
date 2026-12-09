import type { ExeatStatusValue } from "@schoolhub/shared";

/** Pure boarding rules, kept free of the database so they can be tested exhaustively. */
export type Gender = "MALE" | "FEMALE" | "OTHER" | null | undefined;
export type DormitoryGenderValue = "BOYS" | "GIRLS" | "MIXED";

/** Why a pupil cannot live in a dormitory on gender grounds, or null when they can. */
export function genderBlock(dormitory: DormitoryGenderValue, gender: Gender): string | null {
  if (dormitory === "MIXED") return null;
  if (!gender) return "Record the pupil's gender before placing them in a single-gender dormitory.";
  if (dormitory === "BOYS" && gender !== "MALE") return "This is a boys' dormitory.";
  if (dormitory === "GIRLS" && gender !== "FEMALE") return "This is a girls' dormitory.";
  return null;
}

export const hasBed = (capacity: number, occupants: number) => occupants < capacity;

/** A placement covers a date when it started on or before it and has not ended before it. */
export function placementCovers(placement: { effectiveFrom: Date; effectiveTo: Date | null }, date: Date): boolean {
  return placement.effectiveFrom <= date && (placement.effectiveTo === null || placement.effectiveTo >= date);
}

const TRANSITIONS: Record<ExeatStatusValue, ExeatStatusValue[]> = {
  REQUESTED: ["APPROVED", "REJECTED", "CANCELLED"],
  APPROVED: ["SIGNED_OUT", "CANCELLED"],
  SIGNED_OUT: ["RETURNED"],
  REJECTED: [],
  RETURNED: [],
  CANCELLED: [],
};
export const canTransition = (from: ExeatStatusValue, to: ExeatStatusValue) => TRANSITIONS[from].includes(to);

/** Statuses that hold the pupil's leave window: a second request may not overlap them. */
export const LIVE_EXEAT_STATUSES: ExeatStatusValue[] = ["REQUESTED", "APPROVED", "SIGNED_OUT"];

export function windowsOverlap(a: { departAt: Date; expectedReturnAt: Date }, b: { departAt: Date; expectedReturnAt: Date }): boolean {
  return a.departAt < b.expectedReturnAt && b.departAt < a.expectedReturnAt;
}

/** A signed-out pupil who has not come back after the expected return time. */
export const isOverdue = (exeat: { status: ExeatStatusValue; expectedReturnAt: Date }, now: Date) =>
  exeat.status === "SIGNED_OUT" && exeat.expectedReturnAt < now;

/**
 * What the roll call should expect for a pupil: someone signed out on leave at the start of the
 * night is ON_EXEAT. Everything else must be marked by a person, so no default is suggested.
 */
export function suggestedRollCallStatus(
  exeats: { status: ExeatStatusValue; signedOutAt: Date | null; returnedAt: Date | null }[],
  at: Date,
): "ON_EXEAT" | null {
  const away = exeats.some((exeat) => exeat.status === "SIGNED_OUT" && exeat.signedOutAt !== null && exeat.signedOutAt <= at && exeat.returnedAt === null);
  return away ? "ON_EXEAT" : null;
}

/** A roll call must account for every resident exactly once. */
export function rollCallProblems(residentIds: string[], entryIds: string[]): { missing: string[]; unexpected: string[]; duplicates: string[] } {
  const residents = new Set(residentIds);
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const id of entryIds) {
    if (seen.has(id)) duplicates.push(id);
    seen.add(id);
  }
  return {
    missing: residentIds.filter((id) => !seen.has(id)),
    unexpected: [...seen].filter((id) => !residents.has(id)),
    duplicates,
  };
}
