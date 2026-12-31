import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL ?? '';
const enabled = /test/i.test((() => { try { return new URL(url).pathname; } catch { return ''; } })());
const PASSWORD = 'Str0ng!Passw0rd';

/** Better Auth's organization routes never reach the Nest guards, so they are closed in the auth layer. */
describe.skipIf(!enabled)('built-in organization routes (PostgreSQL)', { timeout: 60000 }, () => {
  const run = 'or' + Date.now().toString(36);
  const orgId = run + 'org';
  let db: PrismaClient;
  let auth: { handler: (request: Request) => Promise<Response>; $context: Promise<{ password: { hash: (value: string) => Promise<string> } }> };
  const jars: Record<string, string> = {};
  let ip = 0;

  const call = (path: string, who: string, body?: unknown) =>
    auth.handler(new Request('http://localhost:3000/api/auth' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json', origin: 'http://localhost:5173',
        'x-forwarded-for': `192.0.2.${++ip}`, ...(jars[who] ? { cookie: jars[who] } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BETTER_AUTH_SECRET = 'organization-spec-secret-0123456789abcdef012345';
    process.env.BETTER_AUTH_URL = 'http://localhost:3000';
    process.env.WEB_ORIGIN = 'http://localhost:5173';
    db = (await import('../prisma/prisma.client.js')).prisma;
    const { createAuth } = await import('./auth.factory.js');
    auth = createAuth(db as never) as never;
    await db.organization.create({ data: { id: orgId, name: 'Route School', slug: run } });
    const hash = await (await auth.$context).password.hash(PASSWORD);
    for (const role of ['owner', 'admin', 'teacher', 'student', 'guardian']) {
      const id = run + role;
      await db.user.create({ data: { id, name: role, email: `${id}@example.test`, emailVerified: true } });
      await db.account.create({ data: { id: id + 'a', userId: id, accountId: id, providerId: 'credential', password: hash } });
      await db.member.create({ data: { id: id + 'm', userId: id, organizationId: orgId, role } });
      const response = await call('/sign-in/email', role, { email: `${id}@example.test`, password: PASSWORD });
      jars[role] = response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
      await call('/organization/set-active', role, { organizationId: orgId });
    }
  });

  afterAll(async () => {
    const ids = { startsWith: run };
    await db.session.deleteMany({ where: { userId: ids } });
    await db.account.deleteMany({ where: { userId: ids } });
    await db.organization.deleteMany({ where: { id: ids } });
    await db.user.deleteMany({ where: { id: ids } });
    await db.$disconnect();
  });

  for (const role of ['owner', 'admin', 'teacher', 'student', 'guardian']) {
    it(`refuses management and directory routes to a ${role}`, async () => {
      const requests: [string, unknown?][] = [
        ['/organization/list-members'],
        ['/organization/update', { data: { name: 'Renamed' } }],
        ['/organization/update-member-role', { memberId: run + 'teacherm', role: 'admin' }],
        ['/organization/remove-member', { memberIdOrEmail: run + 'guardianm' }],
        ['/organization/invite-member', { email: 'x@example.test', role: 'admin' }],
        ['/organization/create', { name: 'Other', slug: run + 'other' + role }],
        ['/organization/leave', { organizationId: orgId }],
        ['/organization/delete', { organizationId: orgId }],
      ];
      for (const [path, body] of requests) {
        const response = await call(path, role, body);
        expect({ path, status: response.status }).toEqual({ path, status: 404 });
      }
      expect(await db.member.count({ where: { organizationId: orgId } })).toBe(5);
      expect((await db.organization.findUniqueOrThrow({ where: { id: orgId } })).name).toBe('Route School');
    });
  }

  it('still selects and lists the school without disclosing other members', async () => {
    for (const [path, body] of [['/organization/set-active', { organizationId: orgId }], ['/organization/get-organization?organizationId=' + orgId], ['/organization/list']] as [string, unknown?][]) {
      const response = await call(path, 'student', body);
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toContain(orgId);
      expect(text).not.toContain('@example.test');
    }
  });
});
