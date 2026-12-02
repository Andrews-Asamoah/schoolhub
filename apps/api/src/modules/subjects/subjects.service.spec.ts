import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../../prisma/prisma.service.js";
import { SubjectsService } from "./subjects.service.js";

function setup() {
  const timetableEntry = {
    findMany: vi.fn().mockResolvedValueOnce([
      lesson("lesson-a", "class-a", "strand-a", "teacher-a"),
      lesson("lesson-b", "class-b", "strand-b", "teacher-b"),
    ]).mockResolvedValueOnce([]),
    updateMany: vi.fn(),
    findFirst: vi.fn().mockResolvedValue(null),
  };
  const offerings = [{ id: "offering-a", classId: "class-a" }, { id: "offering-b", classId: "class-b" }];
  const client = {
    subject: { findFirst: vi.fn().mockResolvedValue({ id: "subject" }) },
    subjectStrand: {
      findMany: vi.fn().mockResolvedValue([{ id: "strand-a", isActive: true, contributionPercent: 50 }, { id: "strand-b", isActive: true, contributionPercent: 50 }]),
      update: vi.fn().mockResolvedValueOnce({ id: "strand-a" }).mockResolvedValueOnce({ id: "strand-b" }),
    },
    classSubject: { findMany: vi.fn().mockResolvedValue(offerings), findFirst: vi.fn().mockResolvedValue(null) },
    teacher: {
      count: vi.fn(({ where }: { where: { id: { in: string[] } } }) => where.id.in.length),
    },
    subjectTeacher: {
      findMany: vi.fn().mockResolvedValue([{ teacherId: "teacher-a" }, { teacherId: "teacher-b" }, { teacherId: "teacher-c" }]),
      deleteMany: vi.fn(), createMany: vi.fn(),
    },
    assessmentScore: { findFirst: vi.fn().mockResolvedValue(null) },
    classSubjectStrandAssignment: { deleteMany: vi.fn(), createMany: vi.fn() },
    timetableEntry,
    $transaction: vi.fn((run: (tx: unknown) => unknown) => run(client)),
  };
  const service = new SubjectsService({ client } as unknown as PrismaService);
  vi.spyOn(service, "list").mockResolvedValue([]);
  return { service, timetableEntry };
}

function lesson(id: string, classId: string, subjectStrandId: string, teacherId: string) {
  return {
    id, classId, subjectStrandId, teacherId, academicYearId: "year",
    class: { name: classId === "class-a" ? "JHS 1A" : "JHS 1B" },
    timeSlot: { dayOfWeek: "MONDAY", startTime: "08:00", endTime: "09:00" },
  };
}

function strand(id: string, teacherId: string) {
  return {
    id, name: id, sortOrder: 0, teacherId, contributionPercent: 50, isActive: true,
    assignments: [],
  };
}

describe("subject strand timetable synchronization", () => {
  it("allows teachers to swap lessons across strands in one save", async () => {
    const { service, timetableEntry } = setup();
    await service.setStrands("school", "subject", {
      strands: [strand("strand-a", "teacher-b"), strand("strand-b", "teacher-a")],
    });

    expect(timetableEntry.findMany).toHaveBeenCalledTimes(2);
    expect(timetableEntry.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { notIn: ["lesson-a", "lesson-b"] } }),
    }));
    expect(timetableEntry.updateMany.mock.calls).toEqual([
      [{ where: { schoolId: "school", id: { in: ["lesson-a"] } }, data: { teacherId: "teacher-b" } }],
      [{ where: { schoolId: "school", id: { in: ["lesson-b"] } }, data: { teacherId: "teacher-a" } }],
    ]);
  });

  it("rejects overlapping lessons assigned to the same teacher in one save", async () => {
    const { service, timetableEntry } = setup();
    await expect(service.setStrands("school", "subject", {
      strands: [strand("strand-a", "teacher-c"), strand("strand-b", "teacher-c")],
    })).rejects.toThrow("at the same time");
    expect(timetableEntry.updateMany).not.toHaveBeenCalled();
  });
});
