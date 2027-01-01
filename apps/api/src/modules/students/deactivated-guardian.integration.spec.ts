import "reflect-metadata";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../../env.js", () => ({ env: { NODE_ENV: "test" } }));
import { AcademicsService } from "../academics/academics.service.js";
import { AnnouncementsService } from "../announcements/announcements.service.js";
import { PeopleService } from "../people/people.service.js";
import { MessagesService } from "../messages/messages.service.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { guardianOnlyLockedOut } from "../../common/guards/guardian-access.js";

const url = process.env.TEST_DATABASE_URL ?? "";
const enabled = (() => { try { return /test/i.test(new URL(url).pathname); } catch { return false; } })();

// Deactivating a guardian leaves their sign-in working, so each family query must check the flag.
describe.skipIf(!enabled)("deactivated guardians", { timeout: 60000 }, () => {
  let db: PrismaClient, schoolId = "", clubId = "", classId = "", guardianId = "";
  const tag = "inactiveg" + Date.now().toString(36);
  const parent = tag + "parent", pupil = tag + "pupil";
  const clubs = () => new AcademicsService({ client: db } as never);
  const notices = () => new AnnouncementsService({ client: db } as never, undefined as never);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = (await import("../../prisma/prisma.client.js")).prisma;
    await db.organization.create({ data: { id: tag, name: tag, slug: tag } });
    schoolId = (await db.school.create({ data: { organizationId: tag, name: tag, code: tag, subdomain: tag } })).id;
    classId = (await db.class.create({ data: { schoolId, name: "JHS 1", level: "JHS 1" } })).id;
    await db.user.create({ data: { id: tag + "owner", name: "Owner", email: tag + "owner@example.test" } });
    const profiles: Record<string, string> = {};
    for (const id of [parent, pupil]) {
      await db.user.create({ data: { id, name: id, email: id + "@example.test" } });
      profiles[id] = (await db.userProfile.create({ data: { userId: id, firstName: id, lastName: "Test" } })).id;
    }
    await db.member.create({ data: { id: parent, userId: parent, organizationId: tag, role: "guardian" } });
    const student = await db.student.create({ data: { schoolId, studentId: pupil, profileId: profiles[pupil]!, classId } });
    guardianId = (await db.guardian.create({ data: {
      schoolId, guardianId: parent, profileId: profiles[parent]!, firstName: "P", lastName: "Test",
      phone: "0240000000", relationshipType: "GUARDIAN",
    } })).id;
    await db.guardianStudent.create({ data: { guardianId, studentId: student.id } });
    clubId = (await db.club.create({ data: { schoolId, name: "Chess" } })).id;
    await db.clubMember.create({ data: { clubId, studentId: student.id } });
    await db.announcement.create({ data: {
      schoolId, authorId: pupil, title: "Class trip", content: "Bring lunch",
      target: "SELECTED_CLASS_GUARDIANS", targetClassIds: [classId], status: "PUBLISHED",
    } });
  });

  afterAll(async () => {
    if (!db) return;
    await db.session.deleteMany({ where: { userId: parent } });
    await db.member.deleteMany({ where: { organizationId: tag } });
    await db.announcement.deleteMany({ where: { schoolId } });
    await db.clubMember.deleteMany({ where: { clubId } });
    await db.school.deleteMany({ where: { id: schoolId } });
    await db.organization.deleteMany({ where: { id: tag } });
    await db.userProfile.deleteMany({ where: { userId: { in: [parent, pupil] } } });
    await db.user.deleteMany({ where: { id: { in: [parent, pupil, tag + "owner"] } } });
  });

  it("shows an active guardian the child's club and class notices", async () => {
    expect(await clubs().listClubs(schoolId, "guardian", parent)).toHaveLength(1);
    expect(await notices().list(schoolId, "guardian", parent)).toHaveLength(1);
  });

  it("shows neither once the school deactivates them", async () => {
    await db.guardian.update({ where: { id: guardianId }, data: { isActive: false } });
    expect(await clubs().listClubs(schoolId, "guardian", parent)).toEqual([]);
    await expect(clubs().getClub(schoolId, clubId, "guardian", parent)).rejects.toThrow(/Club not found/);
    expect(await notices().list(schoolId, "guardian", parent)).toEqual([]);
  });

  const enter = (role?: string) => new SchoolTenantGuard({ client: db } as never, { get: () => undefined } as never).canActivate({
    switchToHttp: () => ({ getRequest: () => ({
      method: "GET", headers: role ? { "x-school-role": role } : {},
      session: { user: { id: parent }, session: { activeOrganizationId: tag } },
    }) }),
    getHandler: () => undefined,
  } as never);
  const people = () => new PeopleService({ client: db } as never, undefined as never);

  it("refuses every school request, sign-in and messages, and signs them out", async () => {
    await db.guardian.update({ where: { id: guardianId }, data: { isActive: true } });
    await expect(enter()).resolves.toBe(true);
    await db.session.create({ data: { id: tag, token: tag, userId: parent, expiresAt: new Date(Date.now() + 60000) } });
    await people().setGuardianStatus(schoolId, guardianId, false);
    await expect(enter()).rejects.toThrow(/deactivated/);
    expect(await db.session.count({ where: { userId: parent } })).toBe(0);
    expect(await guardianOnlyLockedOut(db, [{ userId: parent, role: "guardian", roles: [] }])).toContain(parent);
    await expect(new MessagesService({ client: db } as never, undefined as never).send(
      { id: schoolId, organizationId: tag } as never, { id: tag + "owner" } as never, "owner",
      { recipientIds: [parent], subject: "Hello", body: "Hello" },
    )).rejects.toThrow(/active, permitted member/);
  });

  it("keeps staff access for a guardian who also teaches, and restores access on reactivation", async () => {
    await db.member.update({ where: { userId: parent }, data: { roles: ["teacher"] } });
    await expect(enter()).resolves.toBe(true);
    await expect(enter("guardian")).rejects.toThrow(/deactivated/);
    await db.member.update({ where: { userId: parent }, data: { roles: [] } });
    await people().setGuardianStatus(schoolId, guardianId, true);
    await expect(enter()).resolves.toBe(true);
  });
});
