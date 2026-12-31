import { describe, expect, it, vi } from "vitest";
import { SchoolsService } from "./schools.service.js";

/** Giving a team member the teacher or parent role creates a record, so plan limits apply. */
const full = () => {
  const create = vi.fn();
  const none = { findFirst: async () => null, count: async () => 1, create };
  return {
    create,
    tx: {
      $executeRaw: async () => 0,
      subscription: { findUnique: async () => ({ maxTeachers: 1, maxGuardians: 1, maxStaff: null, maxStudents: null }) },
      user: { findUniqueOrThrow: async () => ({ name: "A Person", email: "a@example.test" }) },
      userProfile: { findUnique: async () => ({ id: "p", phone: "0200000000" }) },
      teacher: none,
      guardian: none,
      department: { findFirst: async () => ({ id: "d" }) },
    },
  };
};

describe("role changes and plan capacity", () => {
  it.each(["ensureTeacherRecord", "ensureGuardianRecord"])("%s refuses to exceed the plan", async (method) => {
    const { tx, create } = full();
    const service = new SchoolsService({} as never) as unknown as Record<string, (...args: unknown[]) => Promise<void>>;
    await expect(service[method]!(tx, "s", "u", method === "ensureTeacherRecord" ? "d" : undefined)).rejects.toMatchObject({
      response: { error: "SUBSCRIPTION_CAPACITY_REACHED" },
    });
    expect(create).not.toHaveBeenCalled();
  });
});
