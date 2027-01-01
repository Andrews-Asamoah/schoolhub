/** A deactivated guardian cannot sign in: real Better Auth instance, real database. */
import { randomBytes } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DB = process.env.TEST_DATABASE_URL;
const ID = "gdeact" + randomBytes(4).toString("hex");
const PASSWORD = "Str0ngPassw0rd!x";

describe.skipIf(!DB)("guardian deactivation sign-in", () => {
  let app: INestApplication, prisma: any, guardianId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = DB!;
    process.env.BETTER_AUTH_SECRET ??= "e2e-secret-e2e-secret-e2e-secret-1234567890";
    process.env.BETTER_AUTH_URL ??= "http://localhost:3001";
    process.env.WEB_ORIGIN ??= "http://localhost:5173";
    const { Test } = await import("@nestjs/testing");
    const { AppModule } = await import("../src/app.module.js");
    ({ prisma } = await import("../src/prisma/prisma.client.js"));
    const { hashPassword } = await import("better-auth/crypto");
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false });
    app.setGlobalPrefix("api");
    await app.init();

    const now = new Date();
    await prisma.user.create({ data: { id: ID, name: ID, email: `${ID}@e2e.test`, emailVerified: true, createdAt: now, updatedAt: now } });
    await prisma.account.create({ data: { id: ID, accountId: ID, providerId: "credential", userId: ID, password: await hashPassword(PASSWORD), createdAt: now, updatedAt: now } });
    await prisma.organization.create({ data: { id: ID, name: ID, slug: ID, createdAt: now, updatedAt: now } });
    const school = await prisma.school.create({ data: { organizationId: ID, name: ID, code: ID, subdomain: ID } });
    await prisma.member.create({ data: { id: ID, organizationId: ID, userId: ID, role: "guardian", createdAt: now, updatedAt: now } });
    const profile = await prisma.userProfile.create({ data: { userId: ID, firstName: "P", lastName: "Test" } });
    guardianId = (await prisma.guardian.create({ data: { schoolId: school.id, guardianId: ID, profileId: profile.id,
      firstName: "P", lastName: "Test", phone: "0240000000", relationshipType: "GUARDIAN" } })).id;
  }, 60_000);

  afterAll(async () => {
    if (prisma) {
      await prisma.school.deleteMany({ where: { organizationId: ID } });
      await prisma.member.deleteMany({ where: { userId: ID } });
      await prisma.organization.deleteMany({ where: { id: ID } });
      await prisma.userProfile.deleteMany({ where: { userId: ID } });
      await prisma.auditLog.deleteMany({ where: { userId: ID } });
      await prisma.user.deleteMany({ where: { id: ID } });
    }
    await app?.close();
  });

  const signIn = () => request(app.getHttpServer()).post("/api/auth/sign-in/email")
    .set("origin", process.env.WEB_ORIGIN!).send({ email: `${ID}@e2e.test`, password: PASSWORD });

  it("allows sign-in while active and refuses it once deactivated", async () => {
    await signIn().expect(200);
    await prisma.guardian.update({ where: { id: guardianId }, data: { isActive: false } });
    const refused = await signIn().expect(403);
    expect(refused.body.message).toMatch(/deactivated/);
  });
});
