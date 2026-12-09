import { describe, expect, it } from "vitest";
import { examScheduleSchema, examSessionSchema, invigilatorRosterSchema, updateExamSessionSchema } from "@schoolhub/shared";
import { findClashes, findIssues, overlaps, requiredInvigilators, type Names, type SessionFacts } from "./exam-rules.js";

const names: Names = {
  classes: new Map([["c1", "JHS 1"], ["c2", "JHS 2"]]),
  teachers: new Map([["t1", "Ms Adu"], ["t2", "Mr Boateng"]]),
  venues: new Map([["v1", "Hall"], ["v2", "Lab"]]),
};
const session = (id: string, patch: Partial<SessionFacts> = {}): SessionFacts => ({
  id, label: `Paper ${id}`, date: "2026-01-12", startTime: "09:00", endTime: "11:00", classIds: ["c1"], venueId: "v1", venueCapacity: 60,
  candidates: 30, invigilators: [{ teacherId: "t1", role: "CHIEF" }], ...patch,
});

describe("overlaps", () => {
  it("is true only for intersecting times on the same day", () => {
    expect(overlaps(session("a"), session("b", { startTime: "10:00", endTime: "12:00" }))).toBe(true);
    expect(overlaps(session("a"), session("b", { startTime: "11:00", endTime: "13:00" }))).toBe(false);
    expect(overlaps(session("a"), session("b", { date: "2026-01-13" }))).toBe(false);
    expect(overlaps(session("a"), session("b", { startTime: "08:00", endTime: "09:00" }))).toBe(false);
  });
});

describe("requiredInvigilators", () => {
  it("is one per N candidates rounded up, and none for an empty paper", () => {
    expect(requiredInvigilators(30, 30)).toBe(1);
    expect(requiredInvigilators(31, 30)).toBe(2);
    expect(requiredInvigilators(0, 30)).toBe(0);
  });
});

describe("findClashes", () => {
  it("flags a class, a venue and a teacher booked twice at the same time", () => {
    const issues = findClashes([session("a"), session("b", { startTime: "10:00", endTime: "12:00" })], names);
    expect(issues.map((issue) => issue.kind).sort()).toEqual(["CLASS_CLASH", "TEACHER_CLASH", "VENUE_CLASH"]);
    expect(issues.find((issue) => issue.kind === "CLASS_CLASH")?.detail).toMatch(/JHS 1/);
    expect(issues.every((issue) => issue.severity === "BLOCKING")).toBe(true);
  });
  it("allows back-to-back papers and different resources", () => {
    expect(findClashes([session("a"), session("b", { startTime: "11:00", endTime: "13:00" })], names)).toEqual([]);
    expect(findClashes([session("a"), session("b", { classIds: ["c2"], venueId: "v2", invigilators: [{ teacherId: "t2", role: "CHIEF" }] })], names)).toEqual([]);
  });
});

describe("findIssues", () => {
  it("is clean for a well-formed paper", () => {
    expect(findIssues([session("a")], 30, names)).toEqual([]);
  });
  it("blocks a paper with no venue or too small a venue", () => {
    expect(findIssues([session("a", { venueId: null })], 30, names).map((i) => i.kind)).toContain("NO_VENUE");
    const over = findIssues([session("a", { candidates: 61 })], 30, names);
    expect(over.find((i) => i.kind === "VENUE_OVER_CAPACITY")).toMatchObject({ severity: "BLOCKING" });
  });
  it("warns, without blocking, about unknown capacity, understaffing, no chief and no candidates", () => {
    const unknown = findIssues([session("a", { venueCapacity: null })], 30, names);
    expect(unknown).toMatchObject([{ kind: "VENUE_CAPACITY_UNKNOWN", severity: "WARNING" }]);
    const thin = findIssues([session("a", { candidates: 61, venueCapacity: 100 })], 30, names).find((i) => i.kind === "UNDER_STAFFED");
    expect(thin).toMatchObject({ severity: "WARNING" });
    expect(thin?.detail).toMatch(/needs 3 invigilator\(s\) for 61 candidates; 1 assigned/);
    expect(findIssues([session("a", { invigilators: [{ teacherId: "t1", role: "INVIGILATOR" }] })], 30, names).map((i) => i.kind)).toEqual(["NO_CHIEF"]);
    expect(findIssues([session("a", { candidates: 0, invigilators: [] })], 30, names).map((i) => i.kind)).toEqual(["NO_CANDIDATES"]);
  });
  it("lists blocking issues before warnings", () => {
    const issues = findIssues([session("a", { venueCapacity: null, venueId: "v1" }), session("b", { startTime: "09:30", endTime: "10:30", venueCapacity: null })], 30, names);
    const severities = issues.map((issue) => issue.severity);
    expect(severities).toEqual([...severities].sort((x, y) => (x === y ? 0 : x === "BLOCKING" ? -1 : 1)));
    expect(severities[0]).toBe("BLOCKING");
  });
});

describe("input schemas", () => {
  it("rejects a schedule that ends before it starts and a paper that ends before it starts", () => {
    const base = { academicYearId: "y", termId: "t", name: "End of term", kind: "END_OF_TERM" as const };
    expect(examScheduleSchema.safeParse({ ...base, startDate: "2026-01-12", endDate: "2026-01-09" }).success).toBe(false);
    expect(examScheduleSchema.safeParse({ ...base, startDate: "2026-01-12", endDate: "2026-01-16" }).success).toBe(true);
    const paper = { date: "2026-01-12", subjectId: "s", classIds: ["c1"] };
    expect(examSessionSchema.safeParse({ ...paper, startTime: "11:00", endTime: "09:00" }).success).toBe(false);
    expect(examSessionSchema.safeParse({ ...paper, startTime: "9:00", endTime: "11:00" }).success).toBe(false);
    expect(examSessionSchema.safeParse({ ...paper, startTime: "09:00", endTime: "11:00", classIds: ["c1", "c1"] }).success).toBe(false);
    expect(updateExamSessionSchema.safeParse({ startTime: "12:00", endTime: "11:00" }).success).toBe(false);
  });
  it("allows one chief and each teacher once", () => {
    expect(invigilatorRosterSchema.safeParse({ invigilators: [{ teacherId: "a", role: "CHIEF" }, { teacherId: "b", role: "CHIEF" }] }).success).toBe(false);
    expect(invigilatorRosterSchema.safeParse({ invigilators: [{ teacherId: "a", role: "CHIEF" }, { teacherId: "a", role: "RELIEF" }] }).success).toBe(false);
    expect(invigilatorRosterSchema.safeParse({ invigilators: [{ teacherId: "a", role: "CHIEF" }, { teacherId: "b", role: "INVIGILATOR" }] }).success).toBe(true);
  });
});
