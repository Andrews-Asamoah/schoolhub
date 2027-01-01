import { describe, expect, it } from "vitest";
import { brandColorWarning, contrastRatio, DEFAULT_PRIMARY_COLOR, DEFAULT_SECONDARY_COLOR, normalizeHexColor } from "./school-branding";

describe("normalizeHexColor", () => {
  it("returns the full upper-case form the API stores", () => {
    expect(normalizeHexColor("#3b82f6")).toBe("#3B82F6");
    expect(normalizeHexColor("3b82f6")).toBe("#3B82F6");
    expect(normalizeHexColor("  #38f ")).toBe("#3388FF");
  });
  it("rejects anything that is not a colour", () => {
    for (const bad of ["", "#12", "#12345", "#1234567", "blue", "#GGGGGG", "rgb(0,0,0)"]) expect(normalizeHexColor(bad)).toBeNull();
  });
});

describe("contrastRatio", () => {
  it("is 21 for black on white and 1 for a colour on itself", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#3B82F6", "#3B82F6")).toBeCloseTo(1, 5);
  });
  it("does not depend on which colour is passed first", () => {
    expect(contrastRatio("#FFFFFF", "#10B981")).toBe(contrastRatio("#10B981", "#FFFFFF"));
  });
  it("is null for an invalid colour", () => {
    expect(contrastRatio("nope", "#FFFFFF")).toBeNull();
  });
});

describe("brandColorWarning", () => {
  it("accepts the school defaults and dark colours", () => {
    expect(brandColorWarning(DEFAULT_PRIMARY_COLOR)).toBeNull();
    expect(brandColorWarning("#1E3A8A")).toBeNull();
  });
  it("warns about colours too light for white text", () => {
    expect(brandColorWarning("#FFFF00")).toMatch(/hard to read/);
    expect(brandColorWarning("#E5E7EB")).toMatch(/hard to read/);
  });
  it("stays quiet while the value is not yet a colour", () => {
    expect(brandColorWarning("#12")).toBeNull();
  });
  it("keeps the default secondary readable too", () => {
    expect(DEFAULT_SECONDARY_COLOR).toBe("#0B3D2A");
    expect(brandColorWarning(DEFAULT_SECONDARY_COLOR)).toBeNull();
  });
});
