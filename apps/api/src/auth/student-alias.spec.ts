import { describe, expect, it } from "vitest";
import { decodeStudentLoginIdentifier, studentLoginAlias } from "@schoolhub/shared";

describe("student login alias", () => {
  it.each(["a.asamoah", "abc260001", "abc/26/001", "abc 26-001", "abc_26.1.", "a..b"])("keeps %s recoverable and a valid address", (id) => {
    const local = studentLoginAlias(id, "wesley").split("@")[0]!;
    expect(local).toMatch(/^[a-z0-9][a-z0-9._+-]*$/);
    expect(local).not.toMatch(/\.\.|\.$/);
    expect(decodeStudentLoginIdentifier(local)).toBe(id);
  });
});
