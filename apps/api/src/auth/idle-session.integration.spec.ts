import { afterAll, describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { idleSessionMiddleware, sessionTokens } from "./idle-session.js";

const url = process.env.TEST_DATABASE_URL;

describe("sessionTokens", () => {
  it("reads signed cookies and bearer tokens, and ignores other cookies", () => {
    expect(sessionTokens({ cookie: "a=1; __Secure-better-auth.session_token=abc.sig%3D", authorization: "Bearer def" })).toEqual(["abc", "def"]);
    expect(sessionTokens({ cookie: "better-auth.session_data=x" })).toEqual([]);
  });
});

describe.skipIf(!url)("idle session enforcement (PostgreSQL)", () => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const userId = `idle-${Date.now()}`;
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  });

  it("ends only tracked sessions that have been idle too long", async () => {
    await db.user.create({ data: { id: userId, name: "Idle", email: `${userId}@example.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() } });
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const rows = { stale: minutesAgo(30), fresh: minutesAgo(5), untracked: null };
    for (const [name, lastActiveAt] of Object.entries(rows)) {
      await db.session.create({ data: { id: `${userId}-${name}`, token: `${userId}-${name}`, userId, expiresAt: new Date(Date.now() + 86_400_000), lastActiveAt } });
    }
    for (const name of Object.keys(rows)) {
      await new Promise<void>((resolve, reject) =>
        idleSessionMiddleware(db)({ headers: { authorization: `Bearer ${userId}-${name}.sig` } } as never, {} as never, (error) => (error ? reject(error) : resolve())));
    }
    const left = await db.session.findMany({ where: { userId }, select: { id: true } });
    expect(left.map((row) => row.id).sort()).toEqual([`${userId}-fresh`, `${userId}-untracked`]);
  });
});
