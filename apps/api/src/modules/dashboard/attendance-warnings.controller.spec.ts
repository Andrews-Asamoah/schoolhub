import { describe, expect, it, vi } from "vitest";
import { AttendanceWarningsController } from "./attendance-warnings.controller.js";

describe("attendance warnings", () => {
  it("flags only pupils below 80% and ignores excused days", async () => {
    const row = (studentId: string, status: string, count: number) => ({ studentId, status, _count: { _all: count } });
    const findMany = vi.fn().mockResolvedValue([{ id: "low", profile: null }, { id: "fine", profile: null }]);
    const client = {
      term: { findFirst: vi.fn().mockResolvedValue({ id: "t", startDate: new Date(), endDate: new Date() }) },
      student: { findMany },
      attendance: { groupBy: vi.fn().mockResolvedValue([row("low", "PRESENT", 7), row("low", "ABSENT", 3), row("fine", "PRESENT", 8), row("fine", "ABSENT", 2), row("fine", "EXCUSED", 9)]) },
    };
    const result = await new AttendanceWarningsController({ client } as never, {} as never).list({ id: "s" } as never, { id: "u" } as never, "guardian");
    expect(result.map((item) => [item.studentId, item.rate])).toEqual([["low", 70]]);
    expect(findMany.mock.calls[0]![0].where.guardians.some.guardian.profile).toEqual({ userId: "u" });
  });
});
