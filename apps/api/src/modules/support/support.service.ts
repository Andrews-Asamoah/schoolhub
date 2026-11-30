import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import type {
  CreateSupportTicketInput,
  SupportTicketReplyInput,
  SupportTicketListQuery,
  UpdateSupportTicketInput,
} from "@schoolhub/shared";

@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService) {}

  listSchoolTickets(schoolId: string, query: SupportTicketListQuery) {
    return this.listTickets({ schoolId, isInternal: false }, query, false);
  }

  listPlatformTickets(query: SupportTicketListQuery) {
    return this.listTickets({}, query, true);
  }

  private async listTickets(
    scope: { schoolId?: string; isInternal?: boolean },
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

  async getSchoolTicket(schoolId: string, ticketId: string) {
    const ticket = await this.prisma.client.supportTicket.findFirst({
      where: { id: ticketId, schoolId, isInternal: false },
      select: {
        id: true,
        subject: true,
        description: true,
        status: true,
        priority: true,
        category: true,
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
      where: { id: ticketId },
      select: {
        id: true,
        subject: true,
        description: true,
        status: true,
        priority: true,
        category: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { replies: true } },
        school: { select: { id: true, name: true, code: true } },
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

  createTicket(
    schoolId: string,
    submittedById: string,
    input: CreateSupportTicketInput,
  ) {
    return this.prisma.client.supportTicket.create({
      data: {
        schoolId,
        submittedById,
        subject: input.subject,
        description: input.description,
        category: input.category,
        priority: input.priority,
      },
      include: {
        submittedBy: { select: { id: true, name: true, email: true } },
        _count: { select: { replies: true } },
      },
    });
  }

  async replyToSchoolTicket(
    schoolId: string,
    ticketId: string,
    authorId: string,
    input: SupportTicketReplyInput,
  ) {
    await this.getSchoolTicket(schoolId, ticketId);
    await this.createReply(ticketId, authorId, input.message);
    return this.getSchoolTicket(schoolId, ticketId);
  }

  async replyToPlatformTicket(
    ticketId: string,
    authorId: string,
    input: SupportTicketReplyInput,
  ) {
    await this.getPlatformTicket(ticketId);
    await this.createReply(ticketId, authorId, input.message);
    return this.getPlatformTicket(ticketId);
  }

  async updateSchoolTicket(
    schoolId: string,
    ticketId: string,
    actorId: string,
    input: UpdateSupportTicketInput,
  ) {
    const ticket = await this.getSchoolTicket(schoolId, ticketId);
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
    return this.getSchoolTicket(schoolId, ticketId);
  }

  async updatePlatformTicket(
    ticketId: string,
    actorId: string,
    input: UpdateSupportTicketInput,
  ) {
    await this.getPlatformTicket(ticketId);
    await this.updateTicket(ticketId, actorId, input);
    return this.getPlatformTicket(ticketId);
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
