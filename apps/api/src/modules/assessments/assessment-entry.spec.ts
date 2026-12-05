import { describe, expect, it } from "vitest";
import {
  classRankGrades,
  coveredClasses,
  REPORTABLE_SCORE_STATUSES,
  computeStudentResult,
  rankByPercentage,
  templateSpecificity,
  validateMarks,
  type EntryComponent,
  type GradeBand,
  type RankBand,
  type TemplateScope,
} from "./assessment-entry.js";

const cls = { id: "c-1a", level: "JHS1", departmentId: "d-jhs" };
const generic: TemplateScope = { isActive: true, termNumber: null, subjectCode: null, classId: null, classIds: [], classLevel: null, departmentId: null };

describe("templateSpecificity", () => {
  it("applies an unrestricted template to everything, as the least specific", () => {
    expect(templateSpecificity(generic, cls, "MTH", 1)).toBe(0);
  });
  it("ignores inactive templates and ones for another term or subject", () => {
    expect(templateSpecificity({ ...generic, isActive: false }, cls, "MTH", 1)).toBeNull();
    expect(templateSpecificity({ ...generic, termNumber: 2 }, cls, "MTH", 1)).toBeNull();
    expect(templateSpecificity({ ...generic, subjectCode: "ENG" }, cls, "MTH", 1)).toBeNull();
    expect(templateSpecificity({ ...generic, subjectCode: "mth" }, cls, "MTH", 1)).toBeGreaterThan(0);
  });
  it("matches a class by id, by level or by department, and rejects others", () => {
    expect(templateSpecificity({ ...generic, classId: "c-1a" }, cls, "MTH", 1)).toBe(8);
    expect(templateSpecificity({ ...generic, classIds: ["c-9", "c-1a"] }, cls, "MTH", 1)).toBe(8);
    expect(templateSpecificity({ ...generic, classLevel: "JHS1" }, cls, "MTH", 1)).toBe(4);
    expect(templateSpecificity({ ...generic, departmentId: "d-jhs" }, cls, "MTH", 1)).toBe(2);
    expect(templateSpecificity({ ...generic, classLevel: "JHS3" }, cls, "MTH", 1)).toBeNull();
    expect(templateSpecificity({ ...generic, classId: "c-2b" }, cls, "MTH", 1)).toBeNull();
  });
  it("prefers the template made for this exact class, subject and term", () => {
    const exact = templateSpecificity({ ...generic, classId: "c-1a", subjectCode: "MTH", termNumber: 1 }, cls, "MTH", 1)!;
    const level = templateSpecificity({ ...generic, classLevel: "JHS1" }, cls, "MTH", 1)!;
    expect(exact).toBeGreaterThan(level);
  });
});

const comp = (id: string, maxMarks: number, weight: number, extra: Partial<EntryComponent> = {}): EntryComponent => ({
  id, maxMarks, weight, isRequired: true, isRepeatable: false, expectedCount: 1, ...extra,
});
const bands: GradeBand[] = [
  { grade: "A", minScore: 80, gradePoint: 4 },
  { grade: "B", minScore: 70, gradePoint: 3 },
  { grade: "C", minScore: 60, gradePoint: 2 },
  { grade: "F", minScore: 0, gradePoint: 0 },
];
const classwork30 = comp("cw", 30, 30);
const exam70 = comp("ex", 70, 70);

describe("computeStudentResult", () => {
  it("adds weighted components and grades when complete", () => {
    const r = computeStudentResult([classwork30, exam70], [{ componentId: "cw", occurrenceIndex: 0, marks: 24 }, { componentId: "ex", occurrenceIndex: 0, marks: 56 }], bands);
    expect(r).toMatchObject({ totalScore: 80, percentage: 80, complete: true, grade: "A", gradePoint: 4 });
  });
  it("scales marks to the component's weight, not its raw maximum", () => {
    // test out of 20 worth 30 percent, exam out of 100 worth 70 percent
    const r = computeStudentResult([comp("t", 20, 30), comp("e", 100, 70)], [{ componentId: "t", occurrenceIndex: 0, marks: 10 }, { componentId: "e", occurrenceIndex: 0, marks: 80 }], bands);
    expect(r.totalScore).toBe(71);          // 10/20*30 + 80/100*70 = 15 + 56
    expect(r.grade).toBe("B");
  });
  it("gives no grade until every required component has a mark", () => {
    const r = computeStudentResult([classwork30, exam70], [{ componentId: "cw", occurrenceIndex: 0, marks: 30 }], bands);
    expect(r).toMatchObject({ complete: false, grade: null, gradePoint: null, percentage: 30 });
  });
  it("lets an optional component be left empty", () => {
    const r = computeStudentResult([classwork30, comp("bonus", 10, 0, { isRequired: false }), exam70], [{ componentId: "cw", occurrenceIndex: 0, marks: 15 }, { componentId: "ex", occurrenceIndex: 0, marks: 35 }], bands);
    expect(r).toMatchObject({ complete: true, percentage: 50, grade: "F" });
  });
  it("averages a repeatable component over the marks entered", () => {
    const quizzes = comp("q", 10, 20, { isRepeatable: true, expectedCount: 3 });
    const r = computeStudentResult([quizzes, comp("e", 80, 80)], [
      { componentId: "q", occurrenceIndex: 0, marks: 10 },
      { componentId: "q", occurrenceIndex: 1, marks: 5 },
      { componentId: "e", occurrenceIndex: 0, marks: 80 },
    ], bands);
    expect(r.totalScore).toBe(95);          // avg(1, .5)=.75 x 20 = 15, plus 80
    expect(r.grade).toBe("A");
  });
  it("still grades a percentage that falls in a gap between bands", () => {
    const r = computeStudentResult([comp("x", 100, 100)], [{ componentId: "x", occurrenceIndex: 0, marks: 79.5 }], bands);
    expect(r.grade).toBe("B");
  });
  it("copes with no components", () => {
    expect(computeStudentResult([], [], bands)).toMatchObject({ percentage: 0, totalScore: 0 });
  });
});

describe("rankByPercentage", () => {
  it("ranks high to low with shared places for ties, skipping ungraded", () => {
    const ranks = rankByPercentage([
      { id: "a", percentage: 90 }, { id: "b", percentage: 75 }, { id: "c", percentage: 75 }, { id: "d", percentage: 60 }, { id: "e", percentage: null },
    ]);
    expect([ranks.get("a"), ranks.get("b"), ranks.get("c"), ranks.get("d"), ranks.has("e")]).toEqual([1, 2, 2, 4, false]);
  });
});

describe("validateMarks", () => {
  const components = [classwork30, exam70, comp("q", 10, 20, { isRepeatable: true, expectedCount: 3 })];
  const entry = (componentId: string, marks: number | null, occurrenceIndex = 0) => ({ studentId: "s1", componentId, occurrenceIndex, marks });
  it("accepts marks within limits, zero, and clearing", () => {
    expect(validateMarks([entry("cw", 30), entry("ex", 0), entry("q", 7, 2), entry("cw", null)], components)).toEqual([]);
  });
  it("rejects negative, too-high and non-numeric marks", () => {
    const problems = validateMarks([entry("cw", 31), entry("ex", -1), entry("ex", Number.NaN)], components);
    expect(problems).toHaveLength(3);
    expect(problems[0].message).toContain("0 and 30");
  });
  it("rejects unknown components and slots that do not exist", () => {
    expect(validateMarks([entry("nope", 1)], components)).toHaveLength(1);
    expect(validateMarks([entry("cw", 1, 1)], components)).toHaveLength(1);     // not repeatable
    expect(validateMarks([entry("q", 1, 3)], components)).toHaveLength(1);      // only 0..2
  });
});

describe("classRankGrades (BECE stanine)", () => {
  const cumulative = [4, 11, 23, 40, 60, 77, 89, 96, 100];
  const stanine: RankBand[] = cumulative.map((maxScore, index) => ({
    grade: String(index + 1),
    minScore: index === 0 ? 0 : cumulative[index - 1]!,
    maxScore,
    gradePoint: 9 - index,
  }));
  const pupils = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ id: `s${index + 1}`, percentage: 100 - index * 0.5 }));

  it("fills each grade with the stanine share of the class", () => {
    const grades = classRankGrades(pupils(100), stanine);
    const counts = Array.from({ length: 9 }, (_, index) => [...grades.values()].filter((g) => g.grade === String(index + 1)).length);
    expect(counts).toEqual([4, 7, 12, 17, 20, 17, 12, 7, 4]);
  });

  it("gives the best pupil grade 1 and the weakest grade 9", () => {
    const grades = classRankGrades(pupils(30), stanine);
    expect(grades.get("s1")).toEqual({ grade: "1", gradePoint: 9 });
    expect(grades.get("s30")).toEqual({ grade: "9", gradePoint: 1 });
  });

  it("grades by position in the class, not by the marks themselves", () => {
    const weakClass = classRankGrades([{ id: "a", percentage: 41 }, { id: "b", percentage: 38 }, { id: "c", percentage: 12 }], stanine);
    const strongClass = classRankGrades([{ id: "a", percentage: 99 }, { id: "b", percentage: 95 }, { id: "c", percentage: 91 }], stanine);
    expect(weakClass.get("a")!.grade).toBe(strongClass.get("a")!.grade);
    expect(weakClass.get("c")!.grade).toBe(strongClass.get("c")!.grade);
  });

  it("gives pupils on equal marks the same grade", () => {
    const grades = classRankGrades<string>(
      [{ id: "a", percentage: 90 }, { id: "b", percentage: 70 }, { id: "c", percentage: 70 }, { id: "d", percentage: 70 }, { id: "e", percentage: 20 }],
      stanine,
    );
    expect(new Set(["b", "c", "d"].map((id) => grades.get(id)!.grade)).size).toBe(1);
  });

  it("puts a class of one, or a class tied on everything, in the middle band", () => {
    expect(classRankGrades([{ id: "only", percentage: 55 }], stanine).get("only")!.grade).toBe("5");
    const allTied = classRankGrades([{ id: "a", percentage: 60 }, { id: "b", percentage: 60 }, { id: "c", percentage: 60 }], stanine);
    expect([...allTied.values()].every((g) => g.grade === "5")).toBe(true);
  });

  it("returns nothing for an empty class or no bands", () => {
    expect(classRankGrades([], stanine).size).toBe(0);
    expect(classRankGrades(pupils(3), []).size).toBe(0);
  });

  it("is not affected by the order pupils are supplied in", () => {
    const forward = classRankGrades(pupils(40), stanine);
    const reversed = classRankGrades([...pupils(40)].reverse(), stanine);
    for (const [id, grade] of forward) expect(reversed.get(id)).toEqual(grade);
  });

  it("leaves per-pupil grading empty for class-ranked scales so the class pass can fill it in", () => {
    const r = computeStudentResult([classwork30, exam70], [{ componentId: "cw", occurrenceIndex: 0, marks: 24 }, { componentId: "ex", occurrenceIndex: 0, marks: 56 }], stanine, "CLASS_RANK");
    expect(r).toMatchObject({ percentage: 80, complete: true, grade: null, gradePoint: null });
  });
});

describe("coveredClasses", () => {
  const classes = [
    { id: "a", level: "JHS3", departmentId: null, academicYearId: "y1" },
    { id: "b", level: "JHS3", departmentId: null, academicYearId: "y1" },
    { id: "c", level: "JHS2", departmentId: null, academicYearId: "y1" },
    { id: "old", level: "JHS3", departmentId: null, academicYearId: "y0" },
    { id: "any", level: "JHS3", departmentId: null, academicYearId: null },
  ];
  const scope = { classId: null, classIds: [] as string[], classLevel: null, departmentId: null };

  it("uses exactly the classes an assessment names", () => {
    expect(coveredClasses({ ...scope, classIds: ["a", "c"] }, classes, "y1").map((k) => k.id)).toEqual(["a", "c"]);
  });
  it("covers every class when the assessment names none", () => {
    expect(coveredClasses(scope, classes, "y1").map((k) => k.id)).toEqual(["a", "b", "c", "any"]);
  });
  it("covers a class level, and ignores classes of other years", () => {
    expect(coveredClasses({ ...scope, classLevel: "JHS3" }, classes, "y1").map((k) => k.id)).toEqual(["a", "b", "any"]);
    expect(coveredClasses({ ...scope, classLevel: "JHS3" }, classes).map((k) => k.id)).toContain("old");
  });
});

describe("REPORTABLE_SCORE_STATUSES", () => {
  it("counts signed-off marks but never drafts", () => {
    expect(REPORTABLE_SCORE_STATUSES).toEqual(["SUBMITTED", "REVIEWED", "FINAL"]);
  });
});

describe("computeStudentResult for a subject with teaching areas", () => {
  // One set of components, shared by every area: a class test worth 30% and an exam worth 70%.
  const shared: EntryComponent[] = [
    { id: "test", maxMarks: 30, weight: 30, isRequired: true, isRepeatable: false, expectedCount: 1 },
    { id: "exam", maxMarks: 100, weight: 70, isRequired: true, isRepeatable: false, expectedCount: 1 },
  ];
  const areas = [{ id: "a", weight: 50 }, { id: "b", weight: 50 }];
  const cell = (componentId: string, scopeKey: string, marks: number) => ({ componentId, occurrenceIndex: 0, scopeKey, marks });
  const bands: GradeBand[] = [{ grade: "A", minScore: 70, gradePoint: 4 }, { grade: "F", minScore: 0, gradePoint: 0 }];
  const both = [cell("test", "a", 30), cell("exam", "a", 50), cell("test", "b", 15), cell("exam", "b", 100)];

  it("marks each area out of its own marks, then combines them by their shares", () => {
    const result = computeStudentResult(shared, both, bands, "SCORE_BANDS", areas);
    expect(result).toMatchObject({ percentage: 75, complete: true, grade: "A" });
  });
  it("scores one area's sheet out of that area alone", () => {
    const result = computeStudentResult(shared, both.filter((c) => c.scopeKey === "a"), bands, "SCORE_BANDS", [areas[0]!]);
    expect(result).toMatchObject({ percentage: 65, complete: true });
  });
  it("gives no grade until every area has its required marks", () => {
    const result = computeStudentResult(shared, both.filter((c) => c.scopeKey === "a"), bands, "SCORE_BANDS", areas);
    expect(result.complete).toBe(false);
    expect(result.grade).toBeNull();
  });
  it("never lets one area's mark stand in for another's on the same component", () => {
    const onlyA = [cell("test", "a", 30), cell("exam", "a", 100)];
    expect(computeStudentResult(shared, onlyA, bands, "SCORE_BANDS", areas).complete).toBe(false);
  });
  it("adds a component that belongs to one area only to that area", () => {
    const withPractical = [...shared.map((c) => ({ ...c, weight: c.weight * 0.8 })), { id: "practical", maxMarks: 10, weight: 20, isRequired: true, isRepeatable: false, expectedCount: 1, subjectStrandId: "a" }, { id: "extra", maxMarks: 10, weight: 20, isRequired: true, isRepeatable: false, expectedCount: 1, subjectStrandId: "b" }];
    const marks = [cell("test", "a", 30), cell("exam", "a", 100), cell("practical", "a", 10), cell("test", "b", 30), cell("exam", "b", 100), cell("extra", "b", 10)];
    expect(computeStudentResult(withPractical, marks, bands, "SCORE_BANDS", areas)).toMatchObject({ percentage: 100, complete: true });
  });
  it("still reads the areas off pinned components when none are supplied", () => {
    const pinned: EntryComponent[] = [
      { ...shared[0]!, id: "ta", subjectStrandId: "a", subjectStrandWeight: 50 }, { ...shared[1]!, id: "ea", subjectStrandId: "a", subjectStrandWeight: 50 },
      { ...shared[0]!, id: "tb", subjectStrandId: "b", subjectStrandWeight: 50 }, { ...shared[1]!, id: "eb", subjectStrandId: "b", subjectStrandWeight: 50 },
    ];
    const marks = [{ componentId: "ta", occurrenceIndex: 0, marks: 30 }, { componentId: "ea", occurrenceIndex: 0, marks: 50 }, { componentId: "tb", occurrenceIndex: 0, marks: 15 }, { componentId: "eb", occurrenceIndex: 0, marks: 100 }];
    expect(computeStudentResult(pinned, marks, bands).percentage).toBe(75);
  });
  it("treats a subject with no areas as one whole, ignoring where a mark was entered", () => {
    const whole = [cell("test", "ALL", 30), cell("exam", "ALL", 100)];
    expect(computeStudentResult(shared, whole, bands, "SCORE_BANDS", []).percentage).toBe(100);
  });
});
