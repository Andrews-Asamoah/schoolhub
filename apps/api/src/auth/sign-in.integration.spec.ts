import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';

const url = process.env.TEST_DATABASE_URL ?? '';
const enabled = /test/i.test((() => { try { return new URL(url).pathname; } catch { return ''; } })());
const PASSWORD = 'Str0ng!Passw0rd';

/** A TOTP code (RFC 6238) for a base32 secret, so the two-factor flow can be driven for real. */
function totp(secretBase32: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secretBase32.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

/**
 * What the sign-in page receives from the real Better Auth instance for accounts as they can exist in the
 * database. The page's messages and its decision about where to send someone rest on these shapes.
 */
describe.skipIf(!enabled)('sign-in responses the login page relies on (PostgreSQL)', { timeout: 60000 }, () => {
  const run = 'si' + Date.now().toString(36);
  let db: PrismaClient;
  let auth: { handler: (request: Request) => Promise<Response>; $context: Promise<{ password: { hash: (value: string) => Promise<string> } }> };
  let ip = 0;

  const post = (path: string, body: unknown, cookie = '', address = `198.51.100.${++ip}`) =>
    auth.handler(new Request('http://localhost:3000/api/auth' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:5173', 'x-forwarded-for': address, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    }));
  const cookies = (response: Response) => (response.headers.getSetCookie?.() ?? []).map((cookie) => cookie.split(';')[0]).join('; ');
  const signIn = (email: string, password = PASSWORD, address?: string) => post('/sign-in/email', { email, password }, '', address);
  const addr = (name: string) => `${run}.${name}@example.test`;

  async function seed(name: string, data: Record<string, unknown> = {}, email = addr(name)) {
    const hash = await (await auth.$context).password.hash(PASSWORD);
    const id = run + name;
    await db.user.create({ data: { id, name, email, emailVerified: true, ...data } as never });
    await db.account.create({ data: { id: id + 'a', userId: id, accountId: id, providerId: 'credential', password: hash } as never });
    return id;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BETTER_AUTH_SECRET = 'sign-in-spec-secret-0123456789abcdef0123456789';
    process.env.BETTER_AUTH_URL = 'http://localhost:3000';
    process.env.WEB_ORIGIN = 'http://localhost:5173';
    db = (await import('../prisma/prisma.client.js')).prisma;
    const { createAuth } = await import('./auth.factory.js');
    auth = createAuth(db as never) as never;
  });

  afterAll(async () => {
    const ids = { startsWith: run };
    await db.session.deleteMany({ where: { userId: ids } });
    await db.twoFactor.deleteMany({ where: { userId: ids } });
    await db.account.deleteMany({ where: { userId: ids } });
    await db.user.deleteMany({ where: { id: ids } });
    await db.$disconnect();
  });

  it('signs a platform administrator in, sets the session cookie and returns the role the page routes on', async () => {
    await seed('admin', { role: 'superAdmin' });
    const response = await signIn(addr('admin'));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.user.role).toBe('superAdmin');
    expect(cookies(response)).toContain('better-auth.session_token');
    const session = await auth.handler(new Request('http://localhost:3000/api/auth/get-session', { headers: { cookie: cookies(response), origin: 'http://localhost:5173' } }));
    expect((await session.json()).user.role).toBe('superAdmin');
  });

  it('returns the role exactly as stored, so a differently spelled role reaches the page unchanged', async () => {
    await seed('spelling', { role: 'superadmin' });
    const body = await (await signIn(addr('spelling'))).json();
    expect(body.user.role).toBe('superadmin');
  });

  it('lets an account inserted straight into the database with capital letters in its email sign in', async () => {
    const id = await seed('caps', { role: 'user' }, `${run}.Mixed.CASE@Example.TEST`);
    expect((await db.user.findUniqueOrThrow({ where: { id } })).email).toBe(`${run}.mixed.case@example.test`);
    for (const typed of [`${run}.Mixed.CASE@Example.TEST`, `${run}.mixed.case@example.test`]) {
      expect((await signIn(typed)).status).toBe(200);
    }
  });

  it('refuses a wrong password and an unknown address with the same visible message', async () => {
    const wrong = await signIn(addr('admin'), 'definitely-not-it');
    const unknown = await signIn(addr('nobody'));
    for (const response of [wrong, unknown]) {
      expect(response.status).toBe(401);
      expect((await response.json()).message).toBe('Invalid email or password');
    }
  });

  it('tells a suspended account why, with a message the page can show', async () => {
    await seed('banned', { role: 'user', banned: true, banReason: 'test' });
    const response = await signIn(addr('banned'));
    expect(response.status).toBe(403);
    expect((await response.json()).message).toMatch(/banned/i);
  });

  it('asks for a code only when an authenticator is set up, and lists the method', async () => {
    await seed('totp', { role: 'superAdmin' });
    const first = await signIn(addr('totp'));
    const jar = cookies(first);
    const enable = await (await post('/two-factor/enable', { password: PASSWORD }, jar)).json();
    const secret = new URL(enable.totpURI).searchParams.get('secret')!;
    expect((await post('/two-factor/verify-totp', { code: totp(secret) }, jar)).status).toBe(200);

    const again = await signIn(addr('totp'));
    expect(await again.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    const verified = await post('/two-factor/verify-totp', { code: totp(secret) }, cookies(again));
    expect(verified.status).toBe(200);
    // The page routes on this user, so the role must come back after the code step too.
    expect((await verified.json()).user.role).toBe('superAdmin');
  });

  it('reports no usable method when two-step verification is switched on without an authenticator', async () => {
    await seed('broken2fa', { role: 'superAdmin', twoFactorEnabled: true });
    const response = await signIn(addr('broken2fa'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: [] });
    const verify = await post('/two-factor/verify-totp', { code: '123456' }, cookies(response));
    expect(verify.status).toBe(400);
  });

  it('limits sign-in to five attempts a minute for each address, even for the right password', async () => {
    await seed('limited', { role: 'user' });
    const address = '203.0.113.77';
    for (let attempt = 1; attempt <= 5; attempt += 1) expect((await signIn(addr('limited'), 'wrong-wrong-wrong', address)).status).toBe(401);
    const blocked = await signIn(addr('limited'), 'wrong-wrong-wrong', address);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).message).toMatch(/too many requests/i);
    expect((await signIn(addr('limited'), PASSWORD, address)).status).toBe(429);
  });
});
