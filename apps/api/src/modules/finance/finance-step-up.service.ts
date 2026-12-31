import { BadRequestException, Injectable } from "@nestjs/common";
import { AuthService } from "@thallesp/nestjs-better-auth";
import { verifyPassword } from "better-auth/crypto";
import type { IncomingHttpHeaders } from "node:http";
import type { auth } from "../../auth/auth.js";
import { PrismaService } from "../../prisma/prisma.service.js";

export interface StepUpProof {
  totpCode?: string;
  password?: string;
}

/**
 * Proves the person at the keyboard is still the signed-in user before a sensitive change.
 * Accounts with 2FA must give a current authenticator code (Better Auth applies its own
 * lockout); accounts without it must give their password.
 */
@Injectable()
export class FinanceStepUpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService<typeof auth>,
  ) {}

  async verify(userId: string, headers: IncomingHttpHeaders, proof: StepUpProof): Promise<void> {
    const user = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { twoFactorEnabled: true } });
    // 400 rather than 401, so clients do not treat a typo as an expired session.
    if (user?.twoFactorEnabled) {
      if (!proof.totpCode) throw new BadRequestException("Enter the code from your authenticator app.");
      const requestHeaders = new Headers();
      for (const [name, value] of Object.entries(headers)) {
        if (value !== undefined) requestHeaders.set(name, Array.isArray(value) ? value.join(", ") : value);
      }
      try {
        await this.authService.api.verifyTOTP({ body: { code: proof.totpCode }, headers: requestHeaders });
      } catch {
        throw new BadRequestException("That authenticator code was not accepted.");
      }
      return;
    }
    if (!proof.password) throw new BadRequestException("Enter your password to confirm this change.");
    const account = await this.prisma.client.account.findFirst({
      where: { userId, providerId: "credential" }, select: { password: true },
    });
    if (!account?.password || !(await verifyPassword({ hash: account.password, password: proof.password }))) {
      throw new BadRequestException("Your password is incorrect.");
    }
  }
}
