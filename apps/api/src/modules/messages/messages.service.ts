import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isMessageRecipientGroup, MESSAGE_RECIPIENT_GROUPS, type MessageRecipientGroup } from "@schoolhub/shared";
import type { School, Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service.js";
import type { AuthenticatedUser } from "../../common/decorators/current-user.decorator.js";
import { TeacherScopeService } from "../../common/scope/teacher-scope.service.js";
import { guardianOnlyLockedOut } from "../../common/guards/guardian-access.js";
import { richTextPlainText, sanitizeRichText } from "../../common/rich-text.js";

const ALL_ROLES = ["owner", "admin", "headteacher", "teacher", "accountant", "staff", "student", "guardian"];
const RECIPIENT_ROLES: Record<string, string[]> = {
  owner: ALL_ROLES,
  admin: ALL_ROLES,
  headteacher: ALL_ROLES,
  teacher: ["owner", "admin", "headteacher", "teacher", "accountant", "staff"],
  accountant: ["owner", "admin", "headteacher", "accountant", "staff", "guardian"],
  staff: ["owner", "admin", "headteacher", "teacher", "accountant", "staff"],
  guardian: ["owner", "admin", "headteacher", "teacher", "accountant", "staff"],
  student: ["owner", "admin", "headteacher", "teacher"],
};

const BULK_GROUPS: Partial<Record<string, readonly MessageRecipientGroup[]>> = {
  owner: MESSAGE_RECIPIENT_GROUPS,
  admin: MESSAGE_RECIPIENT_GROUPS,
  headteacher: MESSAGE_RECIPIENT_GROUPS,
  teacher: ["student", "guardian"],
  accountant: ["guardian"],
};
const RECIPIENT_PREVIEW_LIMIT = 25;
const DELIVERY_BATCH_SIZE = 1_000;

interface TeacherFamilyRecipients {
  student: string[];
  guardian: string[];
}

function teacherFamilyIds(families?: TeacherFamilyRecipients) {
  return families ? [...families.student, ...families.guardian] : [];
}

function memberRole(group: MessageRecipientGroup): Prisma.memberWhereInput {
  return { OR: [{ role: group }, { roles: { has: group } }] };
}

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  async listRecipients(schoolId: string, organizationId: string, userId: string, role: string, search: string, group?: unknown) {
    const allowedRoles = RECIPIENT_ROLES[role] ?? [];
    if (!allowedRoles.length) return [];
    if (group !== undefined && !isMessageRecipientGroup(group)) {
      throw new BadRequestException("Choose a valid recipient filter.");
    }
    const term = search.trim().slice(0, 100);
    const teacherTargets = teacherFamilyIds(role === "teacher" ? await this.getTeacherFamilyRecipients(schoolId, userId) : undefined);
    const roleConditions = [
      { role: { in: allowedRoles } },
      { roles: { hasSome: allowedRoles } },
      ...(teacherTargets.length ? [{ userId: { in: teacherTargets } }] : []),
    ];
    const members = await this.prisma.client.member.findMany({
      where: {
        organizationId,
        banned: false,
        userId: { not: userId },
        OR: roleConditions,
        ...(group ? { AND: memberRole(group) } : {}),
        ...(term ? {
          user: { OR: [
            { name: { contains: term, mode: "insensitive" } },
            { email: { contains: term, mode: "insensitive" } },
          ] },
        } : {}),
      },
      select: {
        userId: true,
        role: true,
        roles: true,
        user: { select: { id: true, name: true, email: true, image: true } },
      },
      orderBy: { user: { name: "asc" } },
      take: 200,
    });
    const lockedOut = await guardianOnlyLockedOut(this.prisma.client, members, schoolId);
    return members.filter(member => !lockedOut.has(member.userId)).map(({ userId: id, role: primaryRole, roles, user }) => ({
      ...user,
      id,
      role: primaryRole,
      roles,
    }));
  }

  private groupWhere(
    organizationId: string,
    userId: string,
    group: MessageRecipientGroup,
    families?: TeacherFamilyRecipients,
  ): Prisma.memberWhereInput {
    const teacherTargets = group === "teacher" ? undefined : families?.[group];
    return {
      organizationId,
      banned: false,
      userId: { not: userId, ...(teacherTargets ? { in: teacherTargets } : {}) },
      ...memberRole(group),
    };
  }

  async listRecipientGroups(schoolId: string, organizationId: string, userId: string, role: string) {
    const groups = BULK_GROUPS[role] ?? [];
    const families = role === "teacher" ? await this.getTeacherFamilyRecipients(schoolId, userId) : undefined;
    return Promise.all(groups.map(async (group) => ({
      group,
      count: await this.countReachable(schoolId, this.groupWhere(organizationId, userId, group, families)),
    })));
  }

  private async countReachable(schoolId: string, where: Prisma.memberWhereInput) {
    const members = await this.prisma.client.member.findMany({ where, select: { userId: true, role: true, roles: true } });
    const lockedOut = await guardianOnlyLockedOut(this.prisma.client, members, schoolId);
    return members.filter(member => !lockedOut.has(member.userId)).length;
  }

  /**
   * Teachers may message school leadership and colleagues, but personal
   * student/guardian contacts are limited to current classes they teach.
   */
  private async getTeacherFamilyRecipients(schoolId: string, userId: string): Promise<TeacherFamilyRecipients> {
    const classIds = await this.teacherScope.getTaughtClassIds(schoolId, userId);
    if (!classIds.length) return { student: [], guardian: [] };
    const academicYear = await this.prisma.client.academicYear.findFirst({
      where: { schoolId, isCurrent: true },
      include: { terms: { where: { isCurrent: true }, take: 1 } },
    });
    const term = academicYear?.terms[0];
    if (!academicYear || !term) return { student: [], guardian: [] };
    const students = await this.prisma.client.student.findMany({
      where: {
        schoolId,
        deletedAt: null,
        status: "ACTIVE",
        enrollments: {
          some: {
            classId: { in: classIds },
            academicYearId: academicYear.id,
            termId: term.id,
            status: "ACTIVE",
            class: { schoolId },
          },
        },
      },
      select: {
        profile: { select: { userId: true } },
        guardians: {
          where: {
            guardian: {
              schoolId,
              isActive: true,
              deletedAt: null,
              canLogin: true,
            },
          },
          select: {
            guardian: { select: { profile: { select: { userId: true } } } },
          },
        },
      },
    });
    const studentIds = new Set<string>();
    const guardianIds = new Set<string>();
    for (const student of students) {
      studentIds.add(student.profile.userId);
      for (const link of student.guardians) {
        const guardianUserId = link.guardian.profile?.userId;
        if (guardianUserId) guardianIds.add(guardianUserId);
      }
    }
    return { student: [...studentIds], guardian: [...guardianIds] };
  }

  async listMessages(schoolId: string, userId: string, folder: "inbox" | "sent") {
    return this.prisma.client.schoolMessage.findMany({
      where: folder === "sent"
        ? { schoolId, senderId: userId }
        : { schoolId, recipients: { some: { recipientId: userId } } },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        sender: { select: { id: true, name: true, email: true, image: true } },
        ...(folder === "sent" ? { _count: { select: { recipients: true } } } : {}),
        recipients: folder === "sent"
          ? { take: RECIPIENT_PREVIEW_LIMIT, include: { recipient: { select: { id: true, name: true, email: true } } } }
          : { where: { recipientId: userId }, select: { id: true, recipientId: true, isRead: true, readAt: true } },
      },
    });
  }

  /** Cursor history is additive: legacy mobile clients retain their array contract. */
  async listMessagePage(schoolId: string, userId: string, folder: "inbox" | "sent", query: { cursor?: string; search?: string; limit?: string }) {
    const limit = query.limit === undefined ? 30 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException("Choose a page size from 1 to 100.");
    let cursor: { createdAt: string; id: string } | null = null;
    if (query.cursor) {
      try {
        if (query.cursor.length > 1000) throw new Error();
        const value = JSON.parse(Buffer.from(query.cursor, "base64url").toString()) as { createdAt?: unknown; id?: unknown };
        if (typeof value.id !== "string" || !value.id || typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))) throw new Error();
        cursor = { id: value.id, createdAt: value.createdAt };
      } catch { throw new BadRequestException("Invalid message cursor."); }
    }
    const search = query.search?.trim().slice(0, 100);
    const scope: Prisma.SchoolMessageWhereInput = folder === "sent" ? { schoolId, senderId: userId } : { schoolId, recipients: { some: { recipientId: userId } } };
    const rows = await this.prisma.client.schoolMessage.findMany({
      where: { ...scope, AND: [
        ...(search ? [{ OR: [{ subject: { contains: search, mode: "insensitive" as const } }, { body: { contains: search, mode: "insensitive" as const } }] }] : []),
        ...(cursor ? [{ OR: [{ createdAt: { lt: new Date(cursor.createdAt) } }, { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } }] }] : []),
      ] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1,
      include: {
        sender: { select: { id: true, name: true, email: true, image: true } },
        ...(folder === "sent" ? { _count: { select: { recipients: true } } } : {}),
        recipients: folder === "sent" ? { take: RECIPIENT_PREVIEW_LIMIT, include: { recipient: { select: { id: true, name: true, email: true } } } }
          : { where: { recipientId: userId }, select: { id: true, recipientId: true, isRead: true, readAt: true } },
      },
    });
    const items = rows.slice(0, limit), last = items.at(-1);
    const unreadCount = await this.prisma.client.schoolMessageRecipient.count({ where: { recipientId: userId, isRead: false, message: { schoolId } } });
    return { items, unreadCount, nextCursor: rows.length > limit && last ? Buffer.from(JSON.stringify({ createdAt: last.createdAt.toISOString(), id: last.id })).toString("base64url") : null };
  }

  async send(
    school: School,
    sender: AuthenticatedUser,
    role: string,
    input: { recipientIds?: unknown; recipientGroup?: unknown; subject?: unknown; body?: unknown; bodyHtml?: unknown },
  ) {
    const subject = typeof input.subject === "string" ? input.subject.trim() : "";
    if (subject.length < 2 || subject.length > 160) {
      throw new BadRequestException("Subject must contain 2–160 characters.");
    }
    if (input.bodyHtml !== undefined && (typeof input.bodyHtml !== "string" || input.bodyHtml.length > 100_000)) {
      throw new BadRequestException("Message formatting is invalid or too large.");
    }
    const bodyHtml = typeof input.bodyHtml === "string" ? sanitizeRichText(input.bodyHtml) : null;
    const body = bodyHtml === null
      ? (typeof input.body === "string" ? input.body.trim() : "")
      : richTextPlainText(bodyHtml).trim();
    if (!body.length || body.length > 10_000) {
      throw new BadRequestException("Message must contain 1–10,000 characters.");
    }
    const group = input.recipientGroup;
    const listedIds = input.recipientIds === undefined ? [] : input.recipientIds;
    if (group !== undefined && !isMessageRecipientGroup(group)) {
      throw new BadRequestException("Choose a valid recipient group.");
    }
    if (!Array.isArray(listedIds) || listedIds.length > 25 ||
        !listedIds.every((id): id is string => typeof id === "string" && id.trim().length > 0)) {
      throw new BadRequestException("Choose up to 25 valid individual recipients.");
    }
    if (group ? listedIds.length > 0 : listedIds.length === 0) {
      throw new BadRequestException("Choose a recipient group or up to 25 individual recipients.");
    }
    const individualIds = [...new Set(listedIds.map((id) => id.trim()))];
    if (individualIds.includes(sender.id)) {
      throw new BadRequestException("You cannot send a message to yourself.");
    }

    const allowedRoles = RECIPIENT_ROLES[role] ?? [];
    if (!allowedRoles.length || (group && !BULK_GROUPS[role]?.includes(group))) {
      throw new ForbiddenException(group ? "Your role cannot message this group." : "Your role cannot send messages.");
    }
    const families = role === "teacher" ? await this.getTeacherFamilyRecipients(school.id, sender.id) : undefined;
    const teacherTargets = teacherFamilyIds(families);

    return this.prisma.client.$transaction(async (tx) => {
      const memberships = await tx.member.findMany({
        where: group ? this.groupWhere(school.organizationId, sender.id, group, families) : {
          organizationId: school.organizationId,
          banned: false,
          userId: { in: individualIds },
          OR: [
            { role: { in: allowedRoles } },
            { roles: { hasSome: allowedRoles } },
            ...(teacherTargets.length ? [{ userId: { in: teacherTargets } }] : []),
          ],
        },
        select: { userId: true, role: true, roles: true },
      });
      const lockedOut = await guardianOnlyLockedOut(tx, memberships, school.id);
      const recipientIds = [...new Set(memberships.map(({ userId }) => userId).filter(id => !lockedOut.has(id)))];
      if (!group && recipientIds.length !== individualIds.length) {
        throw new ForbiddenException("Every recipient must be an active, permitted member of this school.");
      }
      if (!recipientIds.length) {
        throw new BadRequestException("This group has no eligible recipients.");
      }

      const message = await tx.schoolMessage.create({
        data: { schoolId: school.id, senderId: sender.id, subject, body, bodyHtml },
        include: { sender: { select: { id: true, name: true, email: true, image: true } } },
      });
      for (let index = 0; index < recipientIds.length; index += DELIVERY_BATCH_SIZE) {
        const batch = recipientIds.slice(index, index + DELIVERY_BATCH_SIZE);
        await tx.schoolMessageRecipient.createMany({
          data: batch.map((recipientId) => ({ messageId: message.id, recipientId })),
        });
        await tx.notification.createMany({
          data: batch.map((userId) => ({
            schoolId: school.id,
            userId,
            type: "GENERAL" as const,
            title: `New message from ${message.sender.name}`,
            message: subject,
            link: "/messages",
          })),
        });
      }
      const recipients = await tx.schoolMessageRecipient.findMany({
        where: { messageId: message.id },
        take: RECIPIENT_PREVIEW_LIMIT,
        include: { recipient: { select: { id: true, name: true, email: true } } },
      });
      return { ...message, recipients, _count: { recipients: recipientIds.length } };
    }, { timeout: 30_000 });
  }

  async markRead(schoolId: string, userId: string, messageId: string) {
    const message = await this.prisma.client.schoolMessage.findFirst({
      where: { id: messageId, schoolId, recipients: { some: { recipientId: userId } } },
      select: { id: true },
    });
    if (!message) throw new NotFoundException("Message not found.");
    await this.prisma.client.schoolMessageRecipient.updateMany({
      where: { messageId: message.id, recipientId: userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { success: true };
  }
}
