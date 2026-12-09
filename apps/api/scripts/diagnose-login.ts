/**
 * Explains why one account cannot sign in, or why it lands on the wrong page.
 *
 *   pnpm --filter @schoolhub/api diagnose-login user@example.com
 *
 * Read-only. Looks the address up ignoring capital letters (the sign-in itself does not), then checks the
 * role, suspension, password, two-step verification and school membership, and prints a fix for each problem.
 * It never prints a password hash or any secret. Needs the database credentials, like `reset-2fa`.
 */
import { config } from "dotenv";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
config({ path: resolve(__dirname, "../../../.env") });

import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { diagnoseLogin } from "../src/auth/login-diagnosis.js";

const email = process.argv[2]?.trim();
if (!email || !email.includes("@")) {
  console.error("Usage: pnpm --filter @schoolhub/api diagnose-login <email>");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
  const users = await prisma.user.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    select: {
      id: true, email: true, role: true, banned: true, banExpires: true,
      mustChangePassword: true, temporaryPasswordExpiresAt: true, twoFactorEnabled: true,
    },
  });
  const ids = users.map((user) => user.id);
  const [accounts, twoFactors, members] = await Promise.all([
    prisma.account.findMany({ where: { userId: { in: ids }, providerId: "credential" }, select: { userId: true, password: true } }),
    prisma.twoFactor.findMany({ where: { userId: { in: ids } }, select: { userId: true } }),
    prisma.member.findMany({ where: { userId: { in: ids } }, select: { userId: true, organizationId: true } }),
  ]);

  const { findings, verdict } = diagnoseLogin({
    email,
    users,
    credentials: accounts.map((account) => ({ userId: account.userId, hash: account.password })),
    twoFactorUserIds: twoFactors.map((row) => row.userId),
    memberships: members,
  });

  const mark = { ok: "  ok     ", info: "  note   ", problem: "  PROBLEM" } as const;
  console.log(`\nSign-in check for ${email}\n`);
  for (const finding of findings) {
    console.log(`${mark[finding.level]} ${finding.message}`);
    if (finding.fix) console.log(`           fix: ${finding.fix}`);
  }
  console.log(`\n${verdict}\n`);
  process.exitCode = findings.some((finding) => finding.level === "problem") ? 2 : 0;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
