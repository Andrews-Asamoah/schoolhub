import { describe, expect, it, vi } from "vitest";
import { AssessmentEntryService } from "./assessment-entry.service.js";

const component = (id: string, subjectStrandId: string) => ({
  id, maxMarks: 100, weight: 50, slots: 1, isRepeatable: false, expectedCount: 1, isRequired: true, subjectStrandId, subjectStrandName: subjectStrandId,
});

/** A subject with two teaching areas; `signedElsewhere` are the sign-offs already in the database. */
function fixture(signedElsewhere: string[]) {
  const tx = {
    assessmentEntrySubmission: {
      create: vi.fn(),
      // What a concurrent transaction committed: the database, not the stale context, is the truth.
      findMany: vi.fn().mockResolvedValue(signedElsewhere.map((scopeKey) => ({ scopeKey }))),
    },
    assessmentScore: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  const prisma = {
    client: {
      assessmentScore: {
        findMany: vi.fn().mockResolvedValue([{ studentId: "s1", componentScores: [{ componentId: "a", occurrenceIndex: 0, marksObtained: 50 }, { componentId: "b", occurrenceIndex: 0, marksObtained: 60 }] }]),
      },
      $transaction: async (fn: (tx: unknown) => unknown) => fn(tx),
    },
  };
  const service = new AssessmentEntryService(prisma as never, {} as never);
  Object.assign(service, {
    loadContext: async () => ({
      klass: { id: "class" }, subject: { id: "subject" }, term: { id: "term" }, assignments: { teacherId: null },
      areas: [{ id: "area-a" }, { id: "area-b" }],
      // The context was read before the other teacher signed off, so it still shows no sign-offs.
      templates: [{ id: "tpl", areas: [{ id: "area-a", weight: 50 }, { id: "area-b", weight: 50 }], isLocked: false, deadline: null, extensions: [], submissions: [], method: "SCORE_BANDS", bands: [], components: [component("a", "area-a"), component("b", "area-b")] }],
    }),
    loadRoster: async () => [{ id: "s1" }],
    getSheet: async () => ({}),
  });
  const input = { classId: "class", subjectId: "subject", templateId: "tpl", subjectStrandId: "area-a", excusedStudentIds: [] as string[] };
  return { service, tx, input };
}

describe("assessment submit across teaching areas", () => {
  it("keeps scores as drafts while another area is still open", async () => {
    const { service, tx, input } = fixture([]);
    await service.submit("school", "actor", "admin", input);
    expect(tx.assessmentEntrySubmission.create.mock.calls[0]![0].data).toMatchObject({ subjectStrandId: "area-a", scopeKey: "area-a" });
    expect(tx.assessmentScore.updateMany).not.toHaveBeenCalled();
  });

  it("marks the subject submitted once the last area signs off, even if the context was stale", async () => {
    const { service, tx, input } = fixture(["area-b", "area-a"]);
    await service.submit("school", "actor", "admin", input);
    expect(tx.assessmentScore.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.assessmentScore.updateMany.mock.calls[0]![0].data).toEqual({ status: "SUBMITTED" });
  });

  it("audits each sign-off under its own scope", async () => {
    const { service, tx, input } = fixture([]);
    await service.submit("school", "actor", "admin", input);
    expect(tx.auditLog.create.mock.calls[0]![0].data.entityId).toBe("tpl:class:subject:term:area-a");
  });
});
