import { describe, expect, it, vi } from "vitest";
import { ScholarshipSchemesController } from "./scholarship-schemes.controller.js";

function setup(overrides: { clash?: number } = {}) {
  const tx = {
    scholarshipScheme: { findFirst: vi.fn().mockResolvedValue({ id: "s", name: "Merit", valueType: "FIXED", value: 50 }) },
    student: { count: vi.fn().mockResolvedValue(1) },
    studentScholarship: { count: vi.fn().mockResolvedValue(overrides.clash ?? 0), createMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const client = { $transaction: (run: (value: typeof tx) => unknown) => run(tx) };
  return { tx, controller: new ScholarshipSchemesController({ client } as never) };
}
const school = { id: "school" } as never;
const user = { id: "user" } as never;
const body = { studentIds: ["a", "a"], startDate: "2026-09-01" };

describe("adding students to a scholarship", () => {
  it("copies the scholarship to each student once", async () => {
    const { tx, controller } = setup();
    await controller.add(school, user, "s", body);
    expect(tx.studentScholarship.createMany.mock.calls[0]![0].data).toHaveLength(1);
  });
  it("rejects a student who already has it", async () => {
    const { controller } = setup({ clash: 1 });
    await expect(controller.add(school, user, "s", body)).rejects.toThrow("already has");
  });
  it("rejects a leaving date before the start", () => {
    const { controller } = setup();
    expect(() => controller.add(school, user, "s", { ...body, endDate: "2026-08-01" })).toThrow("leaving date");
  });
});
