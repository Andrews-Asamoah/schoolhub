import { ConflictException, Injectable } from "@nestjs/common";
import { generateId } from "better-auth";
import { randomInt } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { temporaryPasswordExpiry } from "../../common/guards/password-change.js";
import type { AuditAction, Prisma } from "@prisma/client";
import type { IssuedCredentials, Role } from "@schoolhub/shared";
import { authRoleForSchoolRoles } from "../../auth/school-support-role.js";

/** Roles an administrator may provision. "owner" is only created at school enrolment. */
export type ProvisionableRole = Exclude<Role, "owner">;

/**
 * Creates a short guardian sign-in email using the school's email domain.
 * The initial + surname keeps it readable; a four-digit suffix reduces
 * collisions between guardians with similar names.
 */
export function newGuardianLoginEmail(name: string, emailDomain: string) {
  const parts = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const first = parts[0] ?? "guardian";
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  const namePart = (last ? `${first[0]}${last}` : first).slice(0, 24);
  const suffix = randomInt(0, 10_000).toString().padStart(4, "0");
  return `${namePart}-g${suffix}@${emailDomain.trim().toLowerCase()}`;
}

export interface PreparedCredential {
  temporaryPassword: string;
  passwordHash: string;
}

const LOWER = "abcdefghijkmnopqrstuvwxyz"; // no l
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I, O
const DIGITS = "23456789"; // no 0, 1
const SYMBOLS = "@#$%&*+=?";

/**
 * Cryptographically random one-time password that always satisfies the shared
 * password policy and avoids look-alike characters (easy to read out loud).
 */
export function generateTemporaryPassword(length = 16, options: { symbols?: boolean } = {}): string {
  const useSymbols = options.symbols !== false;
  const pick = (alphabet: string) => alphabet[randomInt(0, alphabet.length)]!;
  const all = LOWER + UPPER + DIGITS + (useSymbols ? SYMBOLS : "");
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS)];
  if (useSymbols) chars.push(pick(SYMBOLS));
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

export function toIssuedCredentials(
  loginEmail: string,
  credential: PreparedCredential,
  role: Role,
  loginId?: string,
): IssuedCredentials {
  return {
    loginEmail,
    ...(loginId ? { loginId } : {}),
    temporaryPassword: credential.temporaryPassword,
    role,
    mustChangePassword: true,
  };
}

interface CreateLoginInput {
  name: string;
  email: string;
  role: ProvisionableRole;
  organizationId: string;
  credential: PreparedCredential;
  profile?: Omit<Prisma.UserProfileUncheckedCreateInput, "userId" | "id">;
}

interface ResetLoginInput {
  userId: string;
  role: ProvisionableRole;
  organizationId: string;
  credential: PreparedCredential;
}

@Injectable()
export class CredentialsService {
  /**
   * Random one-time password, unique to this issuance. There are no role
   * defaults: a deterministic password would let anyone who knows a login
   * name (student usernames are predictable by design) take over the account
   * before its owner first signs in. Students and guardians get 12 letters
   * and digits (no symbols) so the password is easy to copy from a printed
   * slip; staff get 16 characters including symbols. Hashing happens before a
   * database transaction opens because scrypt is deliberately slow.
   */
  async prepare(role: Role): Promise<PreparedCredential> {
    const temporaryPassword =
      role === "student" || role === "guardian"
        ? generateTemporaryPassword(12, { symbols: false })
        : generateTemporaryPassword();
    return { temporaryPassword, passwordHash: await hashPassword(temporaryPassword) };
  }

  /** Staff-strength random password, regardless of role (owners and admins). */
  async prepareRandom(): Promise<PreparedCredential> {
    const temporaryPassword = generateTemporaryPassword();
    return { temporaryPassword, passwordHash: await hashPassword(temporaryPassword) };
  }

  /** Create user + credential account + school membership (+ optional profile). */
  async createLogin(tx: Prisma.TransactionClient, input: CreateLoginInput) {
    const email = input.email.trim().toLowerCase();
    const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      throw new ConflictException(
        `The email ${email} already belongs to a SchoolHub account. Use a different email, or reset that person's existing login.`,
      );
    }

    const userId = generateId();
    const now = new Date();
    await tx.user.create({
      data: {
        id: userId,
        name: input.name,
        email,
        emailVerified: false,
        role: authRoleForSchoolRoles([input.role]),
        mustChangePassword: true,
        temporaryPasswordExpiresAt: temporaryPasswordExpiry(now),
        createdAt: now,
        updatedAt: now,
      },
    });
    await tx.account.create({
      data: {
        id: generateId(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: input.credential.passwordHash,
        createdAt: now,
        updatedAt: now,
      },
    });
    await tx.member.create({
      data: {
        id: generateId(),
        organizationId: input.organizationId,
        userId,
        role: input.role,
        createdAt: now,
        updatedAt: now,
      },
    });
    const profile = input.profile
      ? await tx.userProfile.create({ data: { ...input.profile, userId } })
      : null;

    return { userId, email, profileId: profile?.id ?? null };
  }

  /**
   * Like {@link createLogin}, but when the email already belongs to someone in
   * THIS school (for example an administrator registering their own child, or
   * a parent who is later hired as staff) the existing account is reused: the
   * new role is added to it and its profile is filled in. Their password is
   * never touched and no credentials are issued.
   */
  async createOrLinkLogin(tx: Prisma.TransactionClient, input: CreateLoginInput) {
    const email = input.email.trim().toLowerCase();
    const user = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) {
      return { ...(await this.createLogin(tx, input)), linked: false as const };
    }

    const member = await tx.member.findUnique({
      where: { userId: user.id },
      select: { id: true, organizationId: true, role: true, roles: true },
    });
    if (!member || member.organizationId !== input.organizationId) {
      throw new ConflictException(
        `The email ${email} already belongs to a SchoolHub account outside this school, so it cannot be reused here. Use a different email.`,
      );
    }
    if (member.role !== input.role && !member.roles.includes(input.role)) {
      await tx.member.update({
        where: { id: member.id },
        data: { roles: [...member.roles, input.role], updatedAt: new Date() },
      });
    }
    await tx.user.update({
      where: { id: user.id },
      data: { role: authRoleForSchoolRoles([member.role, ...member.roles, input.role]) },
    });

    const profile = await tx.userProfile.findUnique({ where: { userId: user.id } });
    let profileId = profile?.id ?? null;
    if (!profile && input.profile) {
      profileId = (await tx.userProfile.create({ data: { ...input.profile, userId: user.id } })).id;
    } else if (profile && input.profile) {
      // Only fill gaps; never overwrite details the person already has.
      const fill: Prisma.UserProfileUncheckedUpdateInput = {};
      if (!profile.phone && input.profile.phone) fill.phone = input.profile.phone;
      if (!profile.gender && input.profile.gender) fill.gender = input.profile.gender;
      if (!profile.dateOfBirth && input.profile.dateOfBirth) fill.dateOfBirth = input.profile.dateOfBirth;
      if (Object.keys(fill).length) await tx.userProfile.update({ where: { id: profile.id }, data: fill });
    }
    return { userId: user.id, email, profileId, linked: true as const };
  }

  /**
   * Issue a fresh temporary password for an existing user: creates the
   * credential account / membership if they are missing (legacy records),
   * flags the account for a forced change, and signs the user out everywhere.
   */
  async resetLogin(tx: Prisma.TransactionClient, input: ResetLoginInput) {
    const now = new Date();
    const account = await tx.account.findFirst({
      where: { userId: input.userId, providerId: "credential" },
      select: { id: true },
    });
    if (account) {
      await tx.account.update({
        where: { id: account.id },
        data: { password: input.credential.passwordHash, updatedAt: now },
      });
    } else {
      await tx.account.create({
        data: {
          id: generateId(),
          accountId: input.userId,
          providerId: "credential",
          userId: input.userId,
          password: input.credential.passwordHash,
          createdAt: now,
          updatedAt: now,
        },
      });
    }

    const membership = await tx.member.findUnique({
      where: { userId: input.userId },
      select: { organizationId: true },
    });
    if (!membership) {
      await tx.member.create({
        data: {
          id: generateId(),
          organizationId: input.organizationId,
          userId: input.userId,
          role: input.role,
          createdAt: now,
          updatedAt: now,
        },
      });
    } else if (membership.organizationId !== input.organizationId) {
      throw new ConflictException("This account belongs to a different school.");
    }

    await tx.user.update({
      where: { id: input.userId },
      data: {
        mustChangePassword: true,
        passwordChangedAt: null,
        temporaryPasswordExpiresAt: temporaryPasswordExpiry(now),
        updatedAt: now,
      },
    });
    await tx.session.deleteMany({ where: { userId: input.userId } });
  }

  /** Audit entry. Never include passwords or hashes in `details`. */
  async audit(
    tx: Prisma.TransactionClient,
    entry: {
      actorId: string;
      schoolId?: string;
      action: AuditAction;
      entityType: string;
      entityId: string;
      details?: Prisma.InputJsonValue;
    },
  ) {
    await tx.auditLog.create({
      data: {
        userId: entry.actorId,
        schoolId: entry.schoolId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        newValues: entry.details,
      },
    });
  }
}
