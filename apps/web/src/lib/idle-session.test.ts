import { describe, expect, it } from "vitest";
import { idleState } from "./idle-session";

describe("idleState", () => {
  it("warns for the last 30 seconds and then expires", () => {
    expect(idleState(0, 869_000).phase).toBe("active");
    expect(idleState(0, 870_000)).toEqual({ phase: "warning", secondsLeft: 30 });
    expect(idleState(0, 900_000)).toEqual({ phase: "expired", secondsLeft: 0 });
  });
});
