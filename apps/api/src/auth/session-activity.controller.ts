import { Controller, HttpCode, Post } from "@nestjs/common";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { PrismaService } from "../prisma/prisma.service.js";

@Controller("session")
export class SessionActivityController {
  constructor(private readonly prisma: PrismaService) {}

  /** The web app's "a person is still here" signal. */
  @Post("activity")
  @HttpCode(200)
  async activity(@Session() current: UserSession) {
    await this.prisma.client.session.updateMany({ where: { id: current.session.id }, data: { lastActiveAt: new Date() } });
    return { ok: true };
  }
}
