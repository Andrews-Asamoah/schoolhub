import { describe, expect, it } from "vitest";
import { ACTION_FOR_OUTCOME, deviatesFromRules } from "./promotion-rule-run-loader";

describe("deviatesFromRules", () => {
  it("matches each firm outcome to the rollover action it recommends", () => {
    expect(ACTION_FOR_OUTCOME).toEqual({ PROMOTE: "PROMOTED", REPEAT: "REPEATED", GRADUATE: "GRADUATED" });
  });

  it("is false when the decision follows the recommendation", () => {
    expect(deviatesFromRules("PROMOTED", { outcome: "PROMOTE" })).toBe(false);
    expect(deviatesFromRules("GRADUATED", { outcome: "GRADUATE" })).toBe(false);
  });

  it("is true when a firm recommendation is changed, including skipping", () => {
    expect(deviatesFromRules("PROMOTED", { outcome: "REPEAT" })).toBe(true);
    expect(deviatesFromRules("REPEATED", { outcome: "PROMOTE" })).toBe(true);
    expect(deviatesFromRules("SKIPPED", { outcome: "PROMOTE" })).toBe(true);
  });

  it("never treats a decision as an override when the rules deferred to a person or there is no run", () => {
    expect(deviatesFromRules("PROMOTED", { outcome: "REVIEW" })).toBe(false);
    expect(deviatesFromRules("REPEATED", { outcome: "REVIEW" })).toBe(false);
    expect(deviatesFromRules("PROMOTED", undefined)).toBe(false);
  });
});
