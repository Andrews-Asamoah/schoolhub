import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import type {
  CreateSupportTicketInput,
  CreateSchoolSupportCaseInput,
  SupportTicketReplyInput,
  SupportTicketListQuery,
  UpdateSupportTicketInput,
} from "@schoolhub/shared";
import { writeAudit, type AuditActor } from "../../common/audit/audit.js";
import { AccountsService } from "../accounts/accounts.service.js";
import type { School } from "@prisma/client";

@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService, private readonly accounts: AccountsService) {}

  listSchoolTickets(schoolId: string, userId: string, canViewAll: boolean, query: SupportTicketListQuery) {
    return this.listTickets({ schoolId, isInternal: false, ...(!canViewAll ? { submittedById: userId } : {}) }, query, false);
  }

  listSchoolRequests(schoolId: string, userId: string, query: SupportTicketListQuery) {
    return this.listTickets({ schoolId, submittedById: userId }, query, false);
  }

  async createSchoolRequest(schoolId: string, userId: string, input: CreateSupportTicketInput) {
    return this.prisma.client.$transaction(async (tx) => {
      const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { organizationId: true } });
      const administrators = await tx.member.findMany({
        where: { organizationId: school.organizationId, banned: false, OR: [
          { role: { in: ["owner", "admin", "headteacher"] } },
          { roles: { hasSome: ["owner", "admin", "headteacher"] } },
        ] },
        select: { userId: true },
      });
      const ticket = await tx.supportTicket.create({
        data: { schoolId, isInternal: true, submittedById: userId, createdById: userId, subject: input.subject,
          description: input.description, category: input.category, priority: input.priority, requestChannel: "PORTAL" },
        select: { id: true, subject: true, status: true, priority: true, category: true, createdAt: true, updatedAt: true,
          submittedBy: { select: { id: true, name: true, email: true } }, _count: { select: { replies: true } } },
      });
      await tx.notification.createMany({ data: [
        { schoolId, userId, type: "SUPPORT_UPDATE", title: "School support request received", message: "Your school administration has received your request. Follow updates in Support.", link: "/support" },
        ...administrators.filter(({ userId: adminId }) => adminId !== userId).map(({ userId: adminId }) => ({
          schoolId, userId: adminId, type: "SUPPORT_UPDATE" as const, title: "New school support request",
          message: `${ticket.subject} · ${ticket.submittedBy.name}`, link: "/support",
        })),
      ] });
      return ticket;
    });
  }

  async getSchoolRequest(schoolId: string, ticketId: string, userId: string) {
    const ticket = await this.prisma.client.supportTicket.findFirst({ where: { id: ticketId, schoolId, submittedById: userId }, select: { isInternal: true } });
    if (!ticket) throw new NotFoundException("Support ticket not found");
    return ticket.isInternal ? this.getSchoolCase(schoolId, ticketId, userId) : this.getSchoolTicket(schoolId, ticketId, userId, false);
  }

  async replyToSchoolRequest(schoolId: string, ticketId: string, userId: string, input: SupportTicketReplyInput) {
    const ticket = await this.getSchoolRequest(schoolId, ticketId, userId);
    await this.createReply(ticketId, userId, input.message);
    if (!("identityCheck" in ticket)) {
      const admins = await this.prisma.client.user.findMany({ where: { role: "superAdmin", banned: false }, select: { id: true } });
      await this.prisma.client.notification.createMany({ data: admins.map(({ id }) => ({
        schoolId, userId: id, type: "SUPPORT_UPDATE" as const, title: "School replied to an escalated request", message: `${ticket.subject} has a new reply.`, link: "/admin/support",
      })) });
      return this.getSchoolTicket(schoolId, ticketId, userId, false);
    }
    const school = await this.prisma.client.school.findUniqueOrThrow({ where: { id: schoolId }, select: { organizationId: true } });
    const admins = await this.prisma.client.member.findMany({ where: {
      organizationId: school.organizationId, banned: false,
      OR: [{ role: { in: ["owner", "admin", "headteacher"] } }, { roles: { hasSome: ["owner", "admin", "headteacher"] } }],
    }, select: { userId: true } });
    await this.prisma.client.notification.createMany({ data: admins.filter(({ userId: adminId }) => adminId !== userId).map(({ userId: adminId }) => ({
      schoolId, userId: adminId, type: "SUPPORT_UPDATE" as const, title: "School support request updated", message: `${ticket.subject} has a new reply.`, link: "/support",
    })) });
    return this.getSchoolCase(schoolId, ticketId, userId);
  }

  listPlatformTickets(query: SupportTicketListQuery) {
    return this.listTickets({ isInternal: false }, query, true);
  }

  private async listTickets(
    scope: { schoolId?: string; isInternal?: boolean; submittedById?: string },
    query: SupportTicketListQuery,
    includeSchool: boolean,
  ) {
    const { page, limit, status, q } = query;
    const where = {
      ...scope,
      ...(status ? { status } : {}),
      ...(q ? {
        OR: [
          { subject: { contains: q, mode: "insensitive" as const } },
          { description: { contains: q, mode: "insensitive" as const } },
          { category: { contains: q, mode: "insensitive" as const } },
          { submittedBy: { name: { contains: q, mode: "insensitive" as const } } },
          ...(includeSchool ? [{ school: { name: { contains: q, mode: "insensitive" as const } } }] : []),
        ],
      } : {}),
    };
    const [data, total, statuses] = await Promise.all([
      this.prisma.client.supportTicket.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          subject: true,
          status: true,
          priority: true,
          category: true,
          requestChannel: true,
          requestedAccessLevel: true,
          createdBy: { select: { id: true, name: true } },
          createdAt: true,
          updatedAt: true,
          ...(includeSchool ? { school: { select: { id: true, name: true, code: true } } } : {}),
          submittedBy: { select: { id: true, name: true, email: true } },
          _count: { select: { replies: true } },
        },
      }),
      this.prisma.client.supportTicket.count({ where }),
      this.prisma.client.supportTicket.groupBy({
        by: ["status"],
        where: scope,
        _count: { _all: true },
      }),
    ]);
    const counts = Object.fromEntries(statuses.map(({ status: value, _count }) => [value, _count._all]));
    const totalPages = Math.ceil(total / limit);
    return {
      data,
      meta: { total, page, limit, totalPages },
      counts: {
        all: Object.values(counts).reduce((sum, count) => sum + count, 0),
        needsAttention: (counts.OPEN ?? 0) + (counts.IN_PROGRESS ?? 0),
        resolved: (counts.RESOLVED ?? 0) + (counts.CLOSED ?? 0),
      },
    };
  }

  async getSchoolTicket(schoolId: string, ticketId: string, userId: string, canViewAll: boolean) {
    const ticket = await this.prisma.client.supportTicket.findFirst({
      where: { id: ticketId, schoolId, isInternal: false, ...(!canViewAll ? { submittedById: userId } : {}) },
      select: {
        id: true,
        subject: true,
        description: true,
        status: true,
        priority: true,
        category: true,
        requestChannel: true,
        requestedAccessLevel: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { replies: true } },
        submittedBy: { select: { id: true, name: true, email: true } },
        replies: {
          orderBy: { createdAt: "asc" },
          include: { author: { select: { id: true, name: true, role: true } } },
        },
      },
    });
    if (!ticket) throw new NotFoundException("Support ticket not found");
    return ticket;
  }

  async getPlatformTicket(ticketId: string) {
    const ticket = await this.prisma.client.supportTicket.findUnique({
      where: { id: ticketId, isInternal: false },
      select: {
        id: true,
        subject: true,
        description: true,
        status: true,
        priority: true,
        category: true,
        requestChannel: true,
        requestedAccessLevel: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { replies: true } },
        school: { select: { id: true, name: true, code: true, subdomain: true } },
        submittedBy: { select: { id: true, name: true, email: true } },
        replies: {
          orderBy: { createdAt: "asc" },
          include: { author: { select: { id: true, name: true, role: true } } },
        },
      },
    });
    if (!ticket) throw new NotFoundException("Support ticket not found");
    return ticket;
  }

  async createTicket(
    schoolId: string,
    submittedById: string,
    input: CreateSupportTicketInput,
    canRequestSchoolAccess: boolean,
  ) {
    return this.prisma.client.$transaction(async (tx) => {
      const [school, platformAdmins] = await Promise.all([
        tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true } }),
        tx.user.findMany({ where: { role: "superAdmin", banned: false }, select: { id: true } }),
      ]);
      const ticket = await tx.supportTicket.create({
        data: {
          schoolId,
          submittedById,
          subject: input.subject,
          description: input.description,
          category: input.category,
          priority: input.priority,
          requestChannel: canRequestSchoolAccess ? input.requestChannel : "PORTAL",
          requestedAccessLevel: canRequestSchoolAccess ? input.requestedAccessLevel ?? null : null,
          createdById: submittedById,
        },
        include: {
          submittedBy: { select: { id: true, name: true, email: true } },
          _count: { select: { replies: true } },
        },
      });
      await tx.notification.createMany({
        data: [
          {
            schoolId, userId: submittedById, type: "SUPPORT_UPDATE",
            title: "Support request received",
            message: "SchuleHub received your request. Follow replies and progress in your Support page.",
            link: "/support",
          },
          ...platformAdmins.map(({ id }) => ({
            schoolId, userId: id, type: "SUPPORT_UPDATE" as const,
            title: `New request from ${school.name}`,
            message: `${ticket.subject} · ${ticket.submittedBy.name}`,
            link: "/admin/support",
          })),
        ],
      });
      return ticket;
    });
  }

  private async notifyTicketUser(schoolId: string, userId: string, title: string, message: string) {
    await this.prisma.client.notification.create({
      data: { schoolId, userId, type: "SUPPORT_UPDATE", title, message, link: "/support" },
    });
  }

  async listSchoolUsers(schoolId: string, organizationId: string, q: string) {
    const members = await this.prisma.client.member.findMany({
      where: {
        organizationId,
        banned: false,
        user: {
          banned: false,
          ...(q ? { OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { userProfile: { phone: { contains: q } } },
          ] } : {}),
        },
      },
      orderBy: [{ user: { name: "asc" } }, { userId: "asc" }],
      take: 30,
      select: {
        userId: true,
        role: true,
        roles: true,
        user: { select: { id: true, name: true, email: true, userProfile: { select: { phone: true } } } },
      },
    });
    return members
      .filter(({ role, roles }) => ![role, ...roles].some((value) => value === "owner" || value === "admin" || value === "headteacher"))
      .map(({ user, role, roles }) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.userProfile?.phone ?? null,
        role: [...new Set([role, ...roles])].join(", "),
      }));
  }

  async replyToSchoolCase(schoolId: string, ticketId: string, authorId: string, message: string) {
    const ticket = await this.getSchoolCase(schoolId, ticketId);
    await this.createReply(ticketId, authorId, message);
    if (ticket.submittedBy.id !== authorId) {
      await this.notifyTicketUser(schoolId, ticket.submittedBy.id, "Your school support request has an update", "A school administrator replied to your request.");
    } else {
      const school = await this.prisma.client.school.findUniqueOrThrow({ where: { id: schoolId }, select: { organizationId: true } });
      const admins = await this.prisma.client.member.findMany({ where: {
        organizationId: school.organizationId, banned: false,
        OR: [{ role: { in: ["owner", "admin", "headteacher"] } }, { roles: { hasSome: ["owner", "admin", "headteacher"] } }],
      }, select: { userId: true } });
      await this.prisma.client.notification.createMany({ data: admins.filter(({ userId }) => userId !== authorId).map(({ userId }) => ({
        schoolId, userId, type: "SUPPORT_UPDATE" as const, title: "School support request updated", message: `${ticket.subject} has a new reply.`, link: "/support",
      })) });
    }
    return this.getSchoolCase(schoolId, ticketId);
  }

  async updateSchoolCase(schoolId: string, ticketId: string, actorId: string, status: "IN_PROGRESS" | "RESOLVED" | "CLOSED") {
    const ticket = await this.getSchoolCase(schoolId, ticketId);
    if (status === "CLOSED" && ticket.status !== "RESOLVED") {
      throw new BadRequestException("A school support case can only be closed after it is resolved.");
    }
    if (ticket.status === "CLOSED") {
      throw new BadRequestException("This school support case is already closed.");
    }
    await this.updateTicket(ticketId, actorId, { status });
    await this.notifyTicketUser(schoolId, ticket.submittedBy.id, "Your school support request was updated", `Your school marked your request ${this.label(status)}.`);
    return this.getSchoolCase(schoolId, ticketId);
  }

  async listSchoolCases(schoolId: string, query: SupportTicketListQuery) {
    return this.listTickets({ schoolId, isInternal: true }, query, false);
  }

  async getSchoolCase(schoolId: string, ticketId: string, submittedById?: string) {
    const ticket = await this.prisma.client.supportTicket.findFirst({
      where: { id: ticketId, schoolId, isInternal: true, ...(submittedById ? { submittedById } : {}) },
      select: {
        id: true, subject: true, description: true, status: true, priority: true,
        category: true, requestChannel: true, identityCheck: true, identityCheckNotes: true,
        identityVerifiedAt: true, createdAt: true, updatedAt: true,
        requestedAccessLevel: true,
        createdBy: { select: { id: true, name: true } },
        submittedBy: { select: { id: true, name: true, email: true } },
        _count: { select: { replies: true } },
        replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true, role: true } } } },
      },
    });
    if (!ticket) throw new NotFoundException("School support case not found");
    return ticket;
  }

  async createSchoolCase(schoolId: string, organizationId: string, actor: AuditActor, input: CreateSchoolSupportCaseInput) {
    const target = await this.prisma.client.member.findUnique({
      where: { organizationId_userId: { organizationId, userId: input.requesterUserId } },
      select: { banned: true, role: true, roles: true, user: { select: { banned: true } } },
    });
    if (!target || target.banned || target.user.banned) throw new NotFoundException("Active school user not found");
    if ([target.role, ...target.roles].some((value) => value === "owner" || value === "admin" || value === "headteacher")) {
      throw new BadRequestException("Use the platform support channel for school administrator access issues.");
    }
    const now = new Date();
    const ticket = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.supportTicket.create({
        data: {
          schoolId, isInternal: true, submittedById: input.requesterUserId, createdById: actor.id,
          subject: input.subject, description: input.description, category: input.category,
          priority: input.priority, requestChannel: input.requestChannel,
          identityCheck: input.identityCheck, identityCheckNotes: input.identityCheckNotes,
          identityVerifiedAt: now, verifiedById: actor.id,
        },
        select: { id: true, subject: true, status: true, priority: true, category: true, createdAt: true, updatedAt: true, submittedBy: { select: { id: true, name: true, email: true } }, _count: { select: { replies: true } } },
      });
      await tx.notification.create({
        data: {
          schoolId, userId: input.requesterUserId, type: "SUPPORT_UPDATE",
          title: "Your school recorded a support request",
          message: "A school administrator recorded your request and will follow up with you directly. Reply to this request in Support to continue the conversation.",
          link: "/support",
        },
      });
      return created;
    });
    await writeAudit(this.prisma.client, actor, {
      action: "ACCESS_CHANGED", entityType: "school-support.case.created", entityId: ticket.id, schoolId,
      newValues: { requesterUserId: input.requesterUserId, requestChannel: input.requestChannel, identityCheck: input.identityCheck },
    });
    return ticket;
  }

  async escalateSchoolCase(school: School, ticketId: string, actor: AuditActor, requestedAccessLevel: "READ_ONLY" | "MANAGE" | null) {
    const source = await this.getSchoolCase(school.id, ticketId);
    if (["RESOLVED", "CLOSED"].includes(source.status)) {
      throw new BadRequestException("Only an active school support case can be escalated.");
    }
    if (source.replies.some(({ message }) => /^Escalated to (SchuleHub|SchoolHub) ticket /.test(message))) {
      throw new BadRequestException("This school support case has already been escalated to SchuleHub.");
    }
    return this.prisma.client.$transaction(async (tx) => {
      const platformAdmins = await tx.user.findMany({ where: { role: "superAdmin", banned: false }, select: { id: true } });
      const ticket = await tx.supportTicket.create({
        data: {
          schoolId: school.id, submittedById: source.submittedBy.id, createdById: actor.id,
          subject: source.subject, description: source.description, category: source.category,
          priority: source.priority, requestedAccessLevel, requestChannel: "PORTAL",
        },
        select: { id: true, subject: true, status: true, priority: true, category: true, createdAt: true, updatedAt: true,
          submittedBy: { select: { id: true, name: true, email: true } }, _count: { select: { replies: true } } },
      });
      await tx.ticketReply.create({ data: { ticketId: source.id, authorId: actor.id, message: `Escalated to SchuleHub ticket ${ticket.id}.` } });
      await tx.notification.createMany({ data: [
        { schoolId: school.id, userId: source.submittedBy.id, type: "SUPPORT_UPDATE", title: "Your issue was escalated to SchuleHub", message: "Your school administration escalated this issue. Follow the SchuleHub response in your Support page.", link: "/support" },
        ...platformAdmins.map(({ id }) => ({ schoolId: school.id, userId: id, type: "SUPPORT_UPDATE" as const,
          title: `Escalated request from ${school.name}`, message: `${ticket.subject} · escalated by school administration`, link: "/admin/support" })),
      ] });
      return ticket;
    });
  }

  async createUserImpersonationAuthorization(schoolId: string, actor: AuditActor, ticketId: string, reason: string) {
    const ticket = await this.prisma.client.supportTicket.findFirst({
      where: { id: ticketId, schoolId, isInternal: true, status: { in: ["OPEN", "IN_PROGRESS"] }, identityVerifiedAt: { not: null } },
      select: { id: true, submittedById: true, requestChannel: true, subject: true },
    });
    if (!ticket) throw new NotFoundException("An open, verified school support case is required.");
    const expiresAt = new Date(Date.now() + 30 * 60_000);
    const access = await this.prisma.client.userSupportImpersonation.create({
      data: { actorId: actor.id, targetUserId: ticket.submittedById, schoolId, ticketId, reason: reason.trim(), requestChannel: ticket.requestChannel, expiresAt },
      select: { id: true, targetUserId: true, expiresAt: true },
    });
    await writeAudit(this.prisma.client, actor, {
      action: "ACCESS_CHANGED", entityType: "school-support.impersonation.authorized", entityId: access.id, schoolId,
      newValues: { ticketId, targetUserId: ticket.submittedById, requestChannel: ticket.requestChannel, reason: reason.trim(), expiresAt },
    });
    return access;
  }

  async endUserImpersonation(schoolId: string, actor: AuditActor, accessId: string) {
    const access = await this.prisma.client.userSupportImpersonation.findFirst({
      where: { id: accessId, actorId: actor.id, schoolId, endedAt: null },
      select: { id: true, targetUserId: true, ticketId: true, expiresAt: true },
    });
    if (!access) return { success: true };
    const endedAt = new Date();
    await this.prisma.client.userSupportImpersonation.update({ where: { id: accessId }, data: { endedAt } });
    await writeAudit(this.prisma.client, actor, {
      action: "ACCESS_CHANGED", entityType: "school-support.impersonation.ended", entityId: access.id, schoolId,
      oldValues: { expiresAt: access.expiresAt }, newValues: { targetUserId: access.targetUserId, ticketId: access.ticketId, endedAt },
    });
    return { success: true };
  }

  async issueCasePasswordReset(school: School, actor: { id: string; schoolRole?: string }, ticketId: string) {
    const ticket = await this.prisma.client.supportTicket.findFirst({
      where: { id: ticketId, schoolId: school.id, isInternal: true, category: "Account access" },
      select: { submittedById: true },
    });
    if (!ticket) throw new NotFoundException("Account access case not found");
    const profile = await this.prisma.client.userProfile.findUnique({
      where: { userId: ticket.submittedById },
      select: {
        student: { where: { schoolId: school.id, deletedAt: null }, select: { id: true } },
        teacher: { where: { schoolId: school.id, deletedAt: null }, select: { id: true } },
        staff: { where: { schoolId: school.id, deletedAt: null }, select: { id: true } },
        guardians: { where: { schoolId: school.id, deletedAt: null }, select: { id: true }, take: 1 },
      },
    });
    const subject: { kind: "student" | "teacher" | "staff" | "guardian"; id: string } | undefined =
      profile?.student ? { kind: "student", id: profile.student.id } :
      profile?.teacher ? { kind: "teacher", id: profile.teacher.id } :
      profile?.staff ? { kind: "staff", id: profile.staff.id } :
      profile?.guardians[0] ? { kind: "guardian", id: profile.guardians[0].id } : undefined;
    if (!subject) throw new BadRequestException("No resettable login profile was found for this user.");
    return this.accounts.issueCredentials(school, actor, subject.kind, subject.id);
  }

  async replyToSchoolTicket(
    schoolId: string,
    ticketId: string,
    authorId: string,
    input: SupportTicketReplyInput,
    canViewAll: boolean,
  ) {
    const ticket = await this.getSchoolTicket(schoolId, ticketId, authorId, canViewAll);
    await this.createReply(ticketId, authorId, input.message);
    if (ticket.submittedBy.id !== authorId) {
      await this.notifyTicketUser(schoolId, ticket.submittedBy.id, "Your support request has a reply", "A school administrator added an update to your support request.");
    } else {
      const admins = await this.prisma.client.user.findMany({ where: { role: "superAdmin", banned: false }, select: { id: true } });
      await this.prisma.client.notification.createMany({ data: admins.map(({ id }) => ({
        schoolId, userId: id, type: "SUPPORT_UPDATE" as const, title: "School replied to an escalated request", message: `${ticket.subject} has a new reply.`, link: "/admin/support",
      })) });
    }
    return this.getSchoolTicket(schoolId, ticketId, authorId, canViewAll);
  }

  async replyToPlatformTicket(
    ticketId: string,
    authorId: string,
    input: SupportTicketReplyInput,
  ) {
    const ticket = await this.getPlatformTicket(ticketId);
    await this.createReply(ticketId, authorId, input.message);
    if (ticket.submittedBy.id !== authorId && ticket.school) {
      await this.notifyTicketUser(ticket.school.id, ticket.submittedBy.id, "SchuleHub replied to your support request", "A SchuleHub support specialist replied. Open Support to review the conversation.");
    }
    return this.getPlatformTicket(ticketId);
  }

  async updateSchoolTicket(
    schoolId: string,
    ticketId: string,
    actorId: string,
    input: UpdateSupportTicketInput,
  ) {
    const ticket = await this.getSchoolTicket(schoolId, ticketId, actorId, true);
    if (
      input.status !== "CLOSED" ||
      ticket.status !== "RESOLVED" ||
      input.priority !== undefined
    ) {
      throw new BadRequestException(
        "School administrators can only close a ticket after support has resolved it.",
      );
    }
    await this.updateTicket(ticketId, actorId, input);
    const updated = await this.getSchoolTicket(schoolId, ticketId, actorId, true);
    if (updated.submittedBy.id !== actorId) {
      await this.notifyTicketUser(schoolId, updated.submittedBy.id, "Your support request was updated", `A school administrator marked your request ${this.label(input.status)}.`);
    }
    return updated;
  }

  async updatePlatformTicket(
    ticketId: string,
    actorId: string,
    input: UpdateSupportTicketInput,
  ) {
    await this.getPlatformTicket(ticketId);
    await this.updateTicket(ticketId, actorId, input);
    const updated = await this.getPlatformTicket(ticketId);
    if (updated.school) {
      await this.notifyTicketUser(updated.school.id, updated.submittedBy.id, "Your support request was updated", `SchuleHub marked your request ${this.label(input.status)}.`);
    }
    return updated;
  }

  private async createReply(ticketId: string, authorId: string, message: string) {
    const ticket = await this.prisma.client.supportTicket.findUniqueOrThrow({
      where: { id: ticketId },
      select: { status: true },
    });
    if (ticket.status === "CLOSED") {
      throw new BadRequestException("This ticket is closed and cannot receive replies.");
    }

    await this.prisma.client.$transaction([
      this.prisma.client.ticketReply.create({
        data: { ticketId, authorId, message },
      }),
      this.prisma.client.supportTicket.update({
        where: { id: ticketId },
        data: { updatedAt: new Date() },
      }),
    ]);
  }

  private async updateTicket(
    ticketId: string,
    actorId: string,
    input: UpdateSupportTicketInput,
  ) {
    const current = await this.prisma.client.supportTicket.findUniqueOrThrow({
      where: { id: ticketId },
      select: { status: true, priority: true },
    });
    const changes: string[] = [];
    if (input.status !== current.status) {
      changes.push(
        `Status changed from ${this.label(current.status)} to ${this.label(input.status)}.`,
      );
    }
    if (input.priority && input.priority !== current.priority) {
      changes.push(
        `Priority changed from ${this.label(current.priority)} to ${this.label(input.priority)}.`,
      );
    }

    await this.prisma.client.$transaction(async (transaction) => {
      await transaction.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: input.status,
          ...(input.priority ? { priority: input.priority } : {}),
        },
      });
      if (changes.length) {
        await transaction.ticketReply.create({
          data: {
            ticketId,
            authorId: actorId,
            message: changes.join(" "),
          },
        });
      }
    });
  }

  private label(value: string) {
    return value
      .toLowerCase()
      .replaceAll("_", " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }
}
