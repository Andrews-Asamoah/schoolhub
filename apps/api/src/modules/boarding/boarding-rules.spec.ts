import { describe, expect, it } from "vitest";
import { canTransition, genderBlock, hasBed, isOverdue, placementCovers, rollCallProblems, suggestedRollCallStatus, windowsOverlap } from "./boarding-rules.js";

const d = (value: string) => new Date(value);

describe("genderBlock", () => {
  it("lets any pupil into a mixed dormitory, even without a recorded gender", () => {
    expect(genderBlock("MIXED", null)).toBeNull();
    expect(genderBlock("MIXED", "OTHER")).toBeNull();
  });
  it("requires a recorded gender for a single-gender dormitory", () => {
    expect(genderBlock("BOYS", null)).toMatch(/Record the pupil's gender/);
  });
  it("keeps boys' and girls' dormitories separate", () => {
    expect(genderBlock("BOYS", "MALE")).toBeNull();
    expect(genderBlock("BOYS", "FEMALE")).toMatch(/boys/);
    expect(genderBlock("GIRLS", "FEMALE")).toBeNull();
    expect(genderBlock("GIRLS", "MALE")).toMatch(/girls/);
    expect(genderBlock("GIRLS", "OTHER")).toMatch(/girls/);
  });
});

describe("capacity and placement dates", () => {
  it("has a bed only while occupants are below capacity", () => {
    expect(hasBed(2, 1)).toBe(true);
    expect(hasBed(2, 2)).toBe(false);
  });
  it("covers dates from the start to the end, inclusive; an open placement has no end", () => {
    const placement = { effectiveFrom: d("2026-01-10"), effectiveTo: d("2026-03-31") };
    expect(placementCovers(placement, d("2026-01-09"))).toBe(false);
    expect(placementCovers(placement, d("2026-01-10"))).toBe(true);
    expect(placementCovers(placement, d("2026-03-31"))).toBe(true);
    expect(placementCovers(placement, d("2026-04-01"))).toBe(false);
    expect(placementCovers({ effectiveFrom: d("2026-01-10"), effectiveTo: null }, d("2030-01-01"))).toBe(true);
  });
});

describe("exeat workflow", () => {
  it("allows only the defined transitions", () => {
    expect(canTransition("REQUESTED", "APPROVED")).toBe(true);
    expect(canTransition("APPROVED", "SIGNED_OUT")).toBe(true);
    expect(canTransition("SIGNED_OUT", "RETURNED")).toBe(true);
    expect(canTransition("REQUESTED", "SIGNED_OUT")).toBe(false);
    expect(canTransition("SIGNED_OUT", "CANCELLED")).toBe(false);
    expect(canTransition("RETURNED", "REQUESTED")).toBe(false);
    expect(canTransition("REJECTED", "APPROVED")).toBe(false);
  });
  it("detects overlapping leave windows but not back-to-back ones", () => {
    const base = { departAt: d("2026-05-01T08:00:00Z"), expectedReturnAt: d("2026-05-03T18:00:00Z") };
    expect(windowsOverlap(base, { departAt: d("2026-05-03T12:00:00Z"), expectedReturnAt: d("2026-05-05T12:00:00Z") })).toBe(true);
    expect(windowsOverlap(base, { departAt: d("2026-05-03T18:00:00Z"), expectedReturnAt: d("2026-05-05T12:00:00Z") })).toBe(false);
  });
  it("is overdue only when signed out and past the expected return", () => {
    const now = d("2026-05-04T00:00:00Z");
    const returnBy = d("2026-05-03T18:00:00Z");
    expect(isOverdue({ status: "SIGNED_OUT", expectedReturnAt: returnBy }, now)).toBe(true);
    expect(isOverdue({ status: "RETURNED", expectedReturnAt: returnBy }, now)).toBe(false);
    expect(isOverdue({ status: "APPROVED", expectedReturnAt: returnBy }, now)).toBe(false);
    expect(isOverdue({ status: "SIGNED_OUT", expectedReturnAt: d("2026-05-05T00:00:00Z") }, now)).toBe(false);
  });
});

describe("roll call", () => {
  it("suggests ON_EXEAT only for a pupil who is signed out and not yet back", () => {
    const at = d("2026-05-02T20:00:00Z");
    const out = { status: "SIGNED_OUT" as const, signedOutAt: d("2026-05-02T08:00:00Z"), returnedAt: null };
    expect(suggestedRollCallStatus([out], at)).toBe("ON_EXEAT");
    expect(suggestedRollCallStatus([{ ...out, signedOutAt: d("2026-05-03T08:00:00Z") }], at)).toBeNull();
    expect(suggestedRollCallStatus([{ ...out, status: "RETURNED", returnedAt: d("2026-05-02T12:00:00Z") }], at)).toBeNull();
    expect(suggestedRollCallStatus([], at)).toBeNull();
  });
  it("reports missing, unexpected and duplicated pupils", () => {
    expect(rollCallProblems(["a", "b", "c"], ["a", "b", "c"])).toEqual({ missing: [], unexpected: [], duplicates: [] });
    expect(rollCallProblems(["a", "b", "c"], ["a", "b", "b", "x"])).toEqual({ missing: ["c"], unexpected: ["x"], duplicates: ["b"] });
  });
});
