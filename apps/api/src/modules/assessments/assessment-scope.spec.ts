import { describe, expect, it } from "vitest";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { WHOLE_SUBJECT_SCOPE, assertAreaScope, scopeKeyOf, scopeTemplate, scopedComponents, signOffAreaIds, subjectFullySigned } from "./assessment-scope.js";

const components = [
  { id: "a1", subjectStrandId: "area-a" },
  { id: "a2", subjectStrandId: "area-a" },
  { id: "b1", subjectStrandId: "area-b" },
];

describe("scope keys", () => {
  it("uses the teaching area id, or the whole-subject key", () => {
    expect(scopeKeyOf("area-a")).toBe("area-a");
    expect(scopeKeyOf(undefined)).toBe(WHOLE_SUBJECT_SCOPE);
    expect(scopeKeyOf(null)).toBe(WHOLE_SUBJECT_SCOPE);
  });
});

describe("scopedComponents", () => {
  it("keeps one area's components, or all of them for a whole-subject sheet", () => {
    expect(scopedComponents(components, "area-a").map((c) => c.id)).toEqual(["a1", "a2"]);
    expect(scopedComponents(components).map((c) => c.id)).toEqual(["a1", "a2", "b1"]);
  });
});

describe("scopeTemplate", () => {
  const template = { components, submissions: [{ scopeKey: "area-b" }] };
  it("exposes only the area's own components and sign-off", () => {
    const a = scopeTemplate(template, "area-a");
    expect(a.components.map((c) => c.id)).toEqual(["a1", "a2"]);
    expect(a.submission).toBeNull();
    expect(scopeTemplate(template, "area-b").submission).toEqual({ scopeKey: "area-b" });
  });
});

describe("assertAreaScope", () => {
  const template = { components };
  it("requires an area when the subject has teaching areas", () => {
    expect(() => assertAreaScope(template, [{ id: "area-a" }])).toThrow(BadRequestException);
  });
  it("refuses an area the caller cannot see or the assessment lacks", () => {
    expect(() => assertAreaScope(template, [{ id: "area-a" }], "area-b")).toThrow(ForbiddenException);
    expect(() => assertAreaScope(template, [{ id: "area-z" }], "area-z")).toThrow(ForbiddenException);
  });
  it("accepts an allowed area, and a whole-subject sheet when there are no areas", () => {
    expect(() => assertAreaScope(template, [{ id: "area-a" }], "area-a")).not.toThrow();
    expect(() => assertAreaScope({ components: [] }, [])).not.toThrow();
  });
});

describe("subjectFullySigned", () => {
  it("is complete only once every area has signed off", () => {
    expect(subjectFullySigned([], [])).toBe(true);
    expect(subjectFullySigned(["a", "b"], ["a"])).toBe(false);
    expect(subjectFullySigned(["a", "b"], ["b", "a"])).toBe(true);
  });
});

describe("components that name no teaching area", () => {
  const shared: { id: string; subjectStrandId?: string | null }[] = [{ id: "test" }, { id: "exam" }];
  const mixed: { id: string; subjectStrandId?: string | null }[] = [{ id: "test" }, { id: "practical", subjectStrandId: "area-a" }];

  it("apply to every area, bound to the area being entered", () => {
    expect(scopedComponents(shared, "area-b")).toEqual([
      { id: "test", subjectStrandId: "area-b" },
      { id: "exam", subjectStrandId: "area-b" },
    ]);
  });
  it("sit alongside a component pinned to one area", () => {
    expect(scopedComponents(mixed, "area-a").map((c) => c.id)).toEqual(["test", "practical"]);
    expect(scopedComponents(mixed, "area-b").map((c) => c.id)).toEqual(["test"]);
  });
  it("leave a whole-subject sheet untouched", () => {
    expect(scopedComponents(shared)).toBe(shared);
  });
  it("let any of the subject's areas be entered", () => {
    expect(() => assertAreaScope({ components: shared }, [{ id: "area-a" }, { id: "area-b" }], "area-b")).not.toThrow();
  });
  it("sign off over the subject's areas, not over the components", () => {
    const areas = [{ id: "area-a", weight: 50 }, { id: "area-b", weight: 50 }];
    expect(signOffAreaIds({ components: shared, areas })).toEqual(["area-a", "area-b"]);
    expect(signOffAreaIds({ components: shared, areas: [] })).toEqual([]);
    // Older assessments name their areas on the components and still sign off the same way.
    expect(signOffAreaIds({ components: components.map((c) => ({ ...c, subjectStrandWeight: 50 })) })).toEqual(["area-a", "area-b"]);
  });
});
