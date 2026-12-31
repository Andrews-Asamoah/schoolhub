/** Rate limiting, headteacher 2FA and student alias sign-in, over HTTP against a real database. */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";

const DB = process.env.TEST_DATABASE_URL;
const ORIGIN = "http://localhost:5173";
const PASSWORD = "Str0ngPassw0rd!x";
const RUN = randomBytes(4).toString("hex");

describe.skipIf(!DB)("stage 1 security controls (real database)", () => {
  let app: INestApplication;
  let prisma: any;
  let ip = 10;
  const orgId = `sc-org-${RUN}`;
  const sub = `sc-${RUN}`;
  const userIds = ["head", "other", "pupil"].map((n) => `sc-${n}-${RUN}`);
  const [head, other, pupil] = userIds as [string, string, string];
  const server = () => app.getHttpServer();
  const freshIp = () => `10.30.0.${++ip}`;

  const signIn = async (email: string) => {
    const res = await request(server()).post("/api/auth/sign-in/email")
      .set("origin", ORIGIN).set("x-forwarded-for", freshIp()).send({ email, password: PASSWORD });
    return { res, cookie: ([] as string[]).concat(res.headers["set-cookie"] ?? []).map((c) => c.split(";")[0]).join("; ") };
  };

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: DB, BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-1234567890",
      BETTER_AUTH_URL: "http://localhost:3001", WEB_ORIGIN: ORIGIN, NODE_ENV: "test", REQUIRE_2FA_SCHOOL_ADMINS: "true",
    });
    const { Test } = await import("@nestjs/testing");
    const { AppModule } = await import("../src/app.module.js");
    ({ prisma } = await import("../src/prisma/prisma.client.js"));
    const { hashPassword } = await import("better-auth/crypto");
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false });
    (app as unknown as { set(k: string, v: number): void }).set("trust proxy", 1);
    app.setGlobalPrefix("api");
    await app.init();

    await prisma.organization.create({ data: { id: orgId, name: sub, slug: sub, subscriptionStatus: "ACTIVE" } });
    const school = await prisma.school.create({ data: { organizationId: orgId, name: sub, code: sub.toUpperCase(), subdomain: sub } });
    const hash = await hashPassword(PASSWORD);
    for (const [id, role] of [[head, "headteacher"], [other, "staff"], [pupil, "student"]] as const) {
      await prisma.user.create({ data: { id, name: role, email: `${id}@e2e.test`, emailVerified: true } });
      await prisma.account.create({ data: { id: `${id}-a`, accountId: id, providerId: "credential", userId: id, password: hash } });
      await prisma.member.create({ data: { id: `${id}-m`, organizationId: orgId, userId: id, role } });
    }
    const profile = await prisma.userProfile.create({ data: { userId: pupil, firstName: "Ama", lastName: "Pupil" } });
    await prisma.student.create({ data: { schoolId: school.id, profileId: profile.id, studentId: `S-${RUN}`, admissionNumber: `ADM/26/${RUN}`, username: `ama.${RUN}` } });
  });

  afterAll(async () => {
    await prisma.school.deleteMany({ where: { organizationId: orgId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.userProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  it("requires two-factor enrolment from a headteacher", async () => {
    const { cookie } = await signIn(`${head}@e2e.test`);
    const res = await request(server()).get("/api/schools/current").set("cookie", cookie).set("x-school-subdomain", sub);
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain("TWO_FACTOR_REQUIRED");
  });

  it("resolves every name to the same shape and still signs a student in", async () => {
    const resolve = async (identifier: string) =>
      (await request(server()).post(`/api/schools/public/${sub}/resolve-login`).set("origin", ORIGIN).send({ identifier })).body.email as string;
    const real = await resolve(`ama.${RUN}`);
    const invented = await resolve(`nobody.${RUN}`);
    expect(real.split("@")[1]).toBe(invented.split("@")[1]);
    expect(real).not.toContain(pupil);
    const { res } = await signIn(real);
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(pupil);
    expect((await signIn(invented)).res.status).toBe(401);
  });

  it("signs a student in with an admission number containing slashes", async () => {
    const res = await request(server()).post(`/api/schools/public/${sub}/resolve-login`).set("origin", ORIGIN).send({ identifier: `ADM/26/${RUN}` });
    const signedIn = await signIn(res.body.email);
    expect(signedIn.res.body.user?.id).toBe(pupil);
  });

  it("does not let an account rename itself through the built-in route", async () => {
    const { cookie } = await signIn(`${other}@e2e.test`);
    const res = await request(server()).post("/api/auth/update-user").set("origin", ORIGIN).set("cookie", cookie).set("x-forwarded-for", freshIp()).send({ name: "Changed" });
    expect(res.status).toBe(404);
  });

  it("limits each verified user separately and ignores rotating headers from strangers", async () => {
    const a = (await signIn(`${head}@e2e.test`)).cookie;
    const b = (await signIn(`${other}@e2e.test`)).cookie;
    const address = "10.99.0.1";
    const activity = (cookie: string) =>
      request(server()).post("/api/session/activity").set("origin", ORIGIN).set("cookie", cookie).set("x-forwarded-for", address);
    let status = 0;
    for (let i = 0; i <= 120; i += 1) status = (await activity(a)).status;
    expect(status).toBe(429);
    expect((await activity(b)).status).not.toBe(429);

    for (let i = 0; i <= 120; i += 1) {
      status = (await request(server()).get(`/api/schools/public/${sub}`)
        .set("x-forwarded-for", "10.99.0.2").set("x-school-subdomain", `r${i}`).set("authorization", `Bearer junk${i}`)).status;
    }
    expect(status).toBe(429);
  });
});
