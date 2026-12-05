import { describe, expect, it } from "vitest";
import { cellKey, draftChanges, excusedStudentIds, excuseSummary, gradeDescriptions, groupDraftByStudent } from "./assessment-entry";

const cell = (value: string, expectedMarks: number | null = null) => ({ value, expectedMarks });

describe("absence choices", () => {
  const students = [
    { studentId: "a", excused: true, marks: [] },
    { studentId: "b", excused: false, marks: [{}] },
    { studentId: "c", excused: false, marks: [] },
  ];
  it("lets an unsaved choice override the saved one, in both directions", () => {
    expect([...excusedStudentIds(students, {})]).toEqual(["a"]);
    expect([...excusedStudentIds(students, { a: false, c: true })].sort()).toEqual(["c"]);
  });
  it("counts excused pupils who still have marks, and notices a changed choice", () => {
    const draft = { b: true };
    const summary = excuseSummary(students, excusedStudentIds(students, draft), draft);
    expect(summary).toEqual({ conflicts: 1, hasChanges: true });
    expect(excuseSummary(students, excusedStudentIds(students, {}), {})).toEqual({ conflicts: 0, hasChanges: false });
  });
  it("does not call a choice that matches the saved one a change", () => {
    expect(excuseSummary(students, excusedStudentIds(students, { a: true }), { a: true }).hasChanges).toBe(false);
  });
});

describe("draftChanges", () => {
  const saved = new Map([[cellKey("s1", "exam", 0), "50"]]);
  const max = new Map([["exam", 100], ["test", 30]]);
  it("skips cells that still match what is saved, ignoring spaces", () => {
    expect(draftChanges({ [cellKey("s1", "exam", 0)]: cell(" 50 ") }, saved, max)).toEqual([]);
  });
  it("reads a blank as clearing the mark", () => {
    expect(draftChanges({ [cellKey("s1", "exam", 0)]: cell("", 50) }, saved, max)).toEqual([
      { studentId: "s1", componentId: "exam", occurrenceIndex: 0, marks: null, expectedMarks: 50, valid: true },
    ]);
  });
  it("flags marks that are negative, above the maximum or not numbers", () => {
    const result = draftChanges({
      [cellKey("s1", "test", 0)]: cell("31"), [cellKey("s2", "test", 0)]: cell("-1"), [cellKey("s3", "test", 0)]: cell("abc"), [cellKey("s4", "test", 1)]: cell("30"),
    }, saved, max);
    expect(result.map((change) => change.valid)).toEqual([false, false, false, true]);
    expect(result[3]).toMatchObject({ studentId: "s4", occurrenceIndex: 1, marks: 30 });
  });
  it("accepts zero as a recorded mark", () => {
    expect(draftChanges({ [cellKey("s1", "test", 0)]: cell("0") }, saved, max)[0]).toMatchObject({ marks: 0, valid: true });
  });
});

describe("groupDraftByStudent", () => {
  it("gives each pupil only their own cells", () => {
    const draft = { [cellKey("a", "x", 0)]: cell("1"), [cellKey("a", "y", 0)]: cell("2"), [cellKey("b", "x", 0)]: cell("3") };
    const grouped = groupDraftByStudent(draft);
    expect(Object.keys(grouped.get("a")!)).toHaveLength(2);
    expect(Object.keys(grouped.get("b")!)).toHaveLength(1);
  });
  it("keeps a pupil's object when only someone else's cells changed", () => {
    const a = cell("1");
    const first = groupDraftByStudent({ [cellKey("a", "x", 0)]: a, [cellKey("b", "x", 0)]: cell("3") });
    const second = groupDraftByStudent({ [cellKey("a", "x", 0)]: a, [cellKey("b", "x", 0)]: cell("34") }, first);
    expect(second.get("a")).toBe(first.get("a"));
    expect(second.get("b")).not.toBe(first.get("b"));
  });
  it("drops a pupil whose cells were all removed", () => {
    expect(groupDraftByStudent({}, groupDraftByStudent({ [cellKey("a", "x", 0)]: cell("1") })).has("a")).toBe(false);
  });
});

describe("gradeDescriptions", () => {
  it("looks a description up by grade", () => {
    expect(gradeDescriptions([{ grade: "A", description: "Excellent" }]).get("A")).toBe("Excellent");
  });
});
