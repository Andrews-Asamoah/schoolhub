import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { School } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { MessagesService } from "./messages.service.js";

function buildService() {
  const client = {
    member: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    student: { findMany: vi.fn().mockResolvedValue([]) },
    schoolMessage: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({
        id: "message-1",
        subject: "Class update",
        body: "Please see the attached update.",
        sender: { id: "teacher-user", name: "Teacher A", email: "teacher@example.test" },
        recipients: [],
      }),
    },
    schoolMessageRecipient: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    notification: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    $transaction: vi.fn(),
  };
  client.$transaction.mockImplementation(async (callback: (transaction: typeof client) => unknown) => callback(client));
  const teacherScope = {
    getTaughtClassIds: vi.fn().mockResolvedValue(["class-a"]),
  };
  const service = new MessagesService({ client } as never, teacherScope as never);
  return { service, client, teacherScope };
}

const school = { id: "school-a", organizationId: "org-a" } as School;
const sender = { id: "teacher-user", name: "Teacher A", email: "teacher@example.test" } as AuthenticatedUser;

describe("MessagesService school and recipient guards", () => {
  it("validates subject, body and recipients before querying or sending", async () => {
    const { service, client } = buildService();

    await expect(service.send(school, sender, "teacher", {
      recipientIds: [],
      subject: "",
      body: "",
    })).rejects.toBeInstanceOf(BadRequestException);

    expect(client.member.findMany).not.toHaveBeenCalled();
    expect(client.schoolMessage.create).not.toHaveBeenCalled();
  });

  it("stores formatted messages with a readable body for search and mobile clients", async () => {
    const { service, client } = buildService();
    client.member.findMany.mockResolvedValue([{ userId: "recipient" }]);

    await service.send(school, sender, "owner", {
      recipientIds: ["recipient"],
      subject: "School update",
      bodyHtml: '<p class="unused" data-text-align="center">Meet in <strong>Room 2</strong> &amp; bring your book.</p><ul><li><p data-text-align="right">First item</p></li><li><p data-text-align="unsupported">Second item</p></li></ul>',
    });

    expect(client.schoolMessage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        body: "Meet in Room 2 & bring your book.\nFirst item\nSecond item",
        bodyHtml: '<p data-text-align="center">Meet in <strong>Room 2</strong> &amp; bring your book.</p><ul><li><p data-text-align="right">First item</p></li><li><p>Second item</p></li></ul>',
      }),
    }));
  });

  it("preserves literal brackets and entity text in messages from plain-text clients", async () => {
    const { service, client } = buildService();
    client.member.findMany.mockResolvedValue([{ userId: "recipient" }]);
    const body = "Bring a <p> tag and write &amp; exactly.";

    await service.send(school, sender, "owner", { recipientIds: ["recipient"], subject: "School update", body });

    expect(client.schoolMessage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ body, bodyHtml: null }),
    }));
  });

  it("rejects formatted messages with no visible text", async () => {
    const { service, client } = buildService();

    await expect(service.send(school, sender, "owner", {
      recipientIds: ["recipient"],
      subject: "School update",
      bodyHtml: "<blockquote><p>&nbsp;</p></blockquote>",
    })).rejects.toBeInstanceOf(BadRequestException);

    expect(client.schoolMessage.create).not.toHaveBeenCalled();
  });

  it("rejects recipients who are not permitted active members of this school", async () => {
    const { service, client } = buildService();

    await expect(service.send(school, sender, "owner", {
      recipientIds: ["user-from-another-school"],
      subject: "School update",
      body: "Please read the update.",
    })).rejects.toBeInstanceOf(ForbiddenException);

    expect(client.member.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        organizationId: "org-a",
        banned: false,
        userId: { in: ["user-from-another-school"] },
      }),
    }));
    expect(client.schoolMessage.create).not.toHaveBeenCalled();
  });

  it("filters contacts by both primary and additional membership roles", async () => {
    const { service, client } = buildService();

    await service.listRecipients(school.id, school.organizationId, sender.id, "owner", "Lee", "teacher");

    expect(client.member.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        organizationId: school.organizationId,
        AND: { OR: [{ role: "teacher" }, { roles: { has: "teacher" } }] },
        user: { OR: [
          { name: { contains: "Lee", mode: "insensitive" } },
          { email: { contains: "Lee", mode: "insensitive" } },
        ] },
      }),
    }));
  });

  it("delivers a single message to every eligible member in a group in batches", async () => {
    const { service, client } = buildService();
    const members = Array.from({ length: 1_003 }, (_, index) => ({ userId: `guardian-${index}` }));
    client.member.findMany.mockResolvedValue([...members, members[0]]);

    const message = await service.send(school, sender, "admin", {
      recipientGroup: "guardian",
      subject: "School update",
      body: "Please read the update.",
    });

    expect(client.member.findMany).toHaveBeenCalledWith({
      where: {
        organizationId: school.organizationId,
        banned: false,
        userId: { not: sender.id },
        OR: [{ role: "guardian" }, { roles: { has: "guardian" } }],
      },
      select: { userId: true },
    });
    expect(client.schoolMessage.create).toHaveBeenCalledTimes(1);
    expect(client.schoolMessageRecipient.createMany.mock.calls.map(([batch]) => batch.data.length)).toEqual([1_000, 3]);
    expect(client.notification.createMany.mock.calls.map(([batch]) => batch.data.length)).toEqual([1_000, 3]);
    expect(message._count.recipients).toBe(1_003);
  });

  it("counts and sends only to a teacher's assigned students or linked guardians", async () => {
    const { service, client } = buildService();
    client.student.findMany.mockResolvedValue([{
      profile: { userId: "student-user" },
      guardians: [{ guardian: { profile: { userId: "guardian-user" } } }],
    }]);
    client.member.count.mockResolvedValue(1);
    client.member.findMany.mockResolvedValue([{ userId: "student-user" }]);

    await expect(service.listRecipientGroups(school.id, school.organizationId, sender.id, "teacher")).resolves.toEqual([
      { group: "student", count: 1 }, { group: "guardian", count: 1 },
    ]);
    await service.send(school, sender, "teacher", { recipientGroup: "student", subject: "Class news", body: "Latest updates." });

    const eligibleStudents = {
      organizationId: school.organizationId,
      banned: false,
      userId: { not: sender.id, in: ["student-user"] },
      OR: [{ role: "student" }, { roles: { has: "student" } }],
    };
    expect(client.member.count).toHaveBeenCalledWith({ where: eligibleStudents });
    expect(client.member.findMany).toHaveBeenCalledWith({ where: eligibleStudents, select: { userId: true } });
  });

  it("rejects unauthorized groups and mixed group and individual sends", async () => {
    const { service, client } = buildService();
    const message = { recipientGroup: "teacher", subject: "School update", body: "Please read the update." };

    await expect(service.send(school, sender, "student", message)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.send(school, sender, "admin", { ...message, recipientIds: ["extra"] })).rejects.toBeInstanceOf(BadRequestException);
    expect(client.schoolMessage.create).not.toHaveBeenCalled();
  });

  it("restricts inbox reads to the active school and current user", async () => {
    const { service, client } = buildService();

    await service.listMessages("school-a", "user-a", "inbox");

    expect(client.schoolMessage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        schoolId: "school-a",
        recipients: { some: { recipientId: "user-a" } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }));
  });

  it("limits a teacher's student and guardian targets to current classes they teach", async () => {
    const { service, client, teacherScope } = buildService();
    client.student.findMany.mockResolvedValue([{
      profile: { userId: "student-user" },
      guardians: [{ guardian: { profile: { userId: "guardian-user" } } }],
    }]);

    await service.listRecipients("school-a", "org-a", "teacher-user", "teacher", "");

    expect(teacherScope.getTaughtClassIds).toHaveBeenCalledWith("school-a", "teacher-user");
    expect(client.student.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        schoolId: "school-a",
        status: "ACTIVE",
        deletedAt: null,
      }),
    }));
    expect(client.member.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        organizationId: "org-a",
        banned: false,
        OR: expect.arrayContaining([
          { userId: { in: ["student-user", "guardian-user"] } },
        ]),
      }),
    }));
  });
});

it("pages all 250 owned messages stably, including equal timestamps", async () => {
  const { service, client } = buildService();
  Object.assign(client.schoolMessageRecipient, { count: vi.fn().mockResolvedValue(250) });
  const rows = Array.from({ length: 250 }, (_, index) => ({ id: String(250-index).padStart(4,"0"), createdAt: new Date("2026-11-01T12:00:00Z"), recipients: [] }));
  client.schoolMessage.findMany.mockImplementation(async (query: { where: { schoolId: string; recipients: unknown; AND: Array<{ OR: Array<{ id?: { lt: string } }> }> }; take: number }) => {
    expect(query.where.schoolId).toBe("school-a");
    expect(query.where.recipients).toEqual({ some: { recipientId: "user-a" } });
    const cursor = query.where.AND.at(-1)?.OR.at(-1)?.id?.lt;
    return rows.filter(row => !cursor || row.id < cursor).slice(0,query.take) as never;
  });
  const ids: string[] = []; let cursor: string | undefined;
  do {
    const page = await service.listMessagePage("school-a", "user-a", "inbox", { cursor, limit: "30" });
    ids.push(...page.items.map(row => row.id)); cursor = page.nextCursor ?? undefined;
    expect(page.unreadCount).toBe(250);
  } while(cursor);
  expect(ids).toHaveLength(250);expect(new Set(ids).size).toBe(250);
  await expect(service.listMessagePage("school-a", "user-a", "inbox", { cursor:"invalid" })).rejects.toBeInstanceOf(BadRequestException);
  await expect(service.listMessagePage("school-a", "user-a", "inbox", { limit:"10000" })).rejects.toBeInstanceOf(BadRequestException);
});
