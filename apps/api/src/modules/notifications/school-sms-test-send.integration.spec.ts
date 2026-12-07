import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, HttpException } from '@nestjs/common';
import type { PrismaClient, School } from '@prisma/client';
import { SchoolSmsController } from './school-sms.controller.js';
import { SchoolSmsService, maskPhone } from './school-sms.service.js';

vi.mock('../../env.js', () => ({ env: { NODE_ENV: 'test' } }));
const url = process.env.TEST_DATABASE_URL ?? '';
const enabled = (() => {
  try {
    return /test/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
})();

/** The test message goes out through the school's own saved Hubtel account, to the admin's own number. */
describe.skipIf(!enabled)('school SMS test message (PostgreSQL)', { timeout: 60000 }, () => {
  const run = 'smstest-' + Date.now().toString(36);
  const owner = run + '-owner';
  const noPhone = run + '-nophone';
  const credentials = {
    clientId: 'synthetic-client-id',
    clientSecret: 'synthetic-client-secret',
    senderId: 'CampusTest',
    apiBaseUrl: 'https://smsc.hubtel.com/v1/messages' as const,
  };
  let db: PrismaClient;
  let sms: SchoolSmsService;
  const schools: Record<string, string> = {};
  const actor = (id: string) => ({ id, ipAddress: null, userAgent: null });
  const testSms = vi.fn();

  async function school(name: string, connect = true) {
    const org = `${run}-${name}`;
    await db.organization.create({ data: { id: org, slug: org, name: org, subscriptionStatus: 'ACTIVE' } });
    const created = await db.school.create({ data: { organizationId: org, name: org, code: org, subdomain: org } });
    schools[name] = created.id;
    if (connect) await sms.save(created.id, actor(owner), credentials);
    return created.id;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SCHOOL_SMS_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
    process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-0123456789abcdef';
    process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
    process.env.WEB_ORIGIN ??= 'http://localhost:5173';
    db = (await import('../../prisma/prisma.client.js')).prisma;
    sms = new SchoolSmsService({ client: db } as never);
    sms.transport = { testSms };
    await db.user.createMany({
      data: [owner, noPhone].map((id) => ({ id, name: id, email: id + '@example.test', emailVerified: true })),
    });
    await db.userProfile.create({ data: { userId: owner, firstName: 'Ama', lastName: 'Owner', phone: '0241234567' } });
  });

  afterAll(async () => {
    await db.auditLog.deleteMany({ where: { schoolId: { in: Object.values(schools) } } });
    await db.$disconnect();
  });

  it('refuses to send before a Hubtel account is connected', async () => {
    const id = await school('unconnected', false);
    await expect(sms.sendTest(id, actor(owner))).rejects.toThrow(/Connect a Hubtel account/);
    expect(testSms).not.toHaveBeenCalled();
  });

  it('refuses when the administrator has no Ghana mobile number, rather than asking for one in the request', async () => {
    const id = await school('nophone');
    await expect(sms.sendTest(id, actor(noPhone))).rejects.toThrow(/mobile number to your profile/);
    expect(testSms).not.toHaveBeenCalled();
  });

  it("sends through the school's own decrypted credentials to the administrator's own number", async () => {
    testSms.mockResolvedValueOnce({ ok: true, messageId: 'hub-1' });
    const id = await school('ok');
    const result = await sms.sendTest(id, actor(owner));
    expect(result).toEqual({ ok: true, sentTo: maskPhone('+233241234567'), messageId: 'hub-1', senderId: 'CampusTest' });
    expect(testSms).toHaveBeenCalledTimes(1);
    const [account, to, text] = testSms.mock.calls[0]!;
    expect(account).toMatchObject(credentials);
    expect(to).toBe('+233241234567');
    expect(text.length).toBeLessThanOrEqual(160);
  });

  it('never returns the full number, and keeps the number and secrets out of the audit trail', async () => {
    const id = schools.ok!;
    const result = JSON.stringify(await (async () => { testSms.mockResolvedValueOnce({ ok: true, messageId: 'hub-2' }); return sms.sendTest(id, actor(owner)); })());
    expect(result).not.toContain('0241234567');
    expect(result).not.toContain('+233241234567');
    const rows = await db.auditLog.findMany({ where: { schoolId: id, entityType: { startsWith: 'school.sms.test' } } });
    expect(rows.map((row) => row.entityType).sort()).toEqual(['school.sms.test.requested', 'school.sms.test.requested', 'school.sms.test.result', 'school.sms.test.result']);
    const stored = JSON.stringify(rows);
    for (const secret of ['0241234567', '+233241234567', credentials.clientSecret, credentials.clientId]) expect(stored).not.toContain(secret);
  });

  it('does not create a delivery record or touch the daily SMS limit', async () => {
    expect(await db.notificationDelivery.count({ where: { schoolId: schools.ok! } })).toBe(0);
  });

  it('explains a Hubtel failure the administrator can act on, with the status but not the body', async () => {
    testSms.mockResolvedValueOnce({ ok: false, code: 'CREDENTIALS_REJECTED', providerStatus: 401 });
    const id = await school('rejected');
    const result = await sms.sendTest(id, actor(owner));
    expect(result).toMatchObject({ ok: false, code: 'CREDENTIALS_REJECTED', providerStatus: 401, sentTo: maskPhone('+233241234567') });
    expect(result.ok === false && result.message).toMatch(/Client ID or Client secret \(HTTP 401\)/);
    const audit = await db.auditLog.findFirstOrThrow({ where: { schoolId: id, entityType: 'school.sms.test.result' } });
    expect(audit.newValues).toEqual({ ok: false, code: 'CREDENTIALS_REJECTED', providerStatus: 401 });
  });

  it('limits tests to five an hour for a school, and a sixth is not sent', async () => {
    testSms.mockResolvedValue({ ok: true, messageId: 'hub-x' });
    const id = await school('cap');
    testSms.mockClear();
    for (let attempt = 0; attempt < 5; attempt += 1) await sms.sendTest(id, actor(owner));
    await expect(sms.sendTest(id, actor(owner))).rejects.toMatchObject({ status: 429 });
    await expect(sms.sendTest(id, actor(owner))).rejects.toBeInstanceOf(HttpException);
    expect(testSms).toHaveBeenCalledTimes(5);
  });

  it('holds the limit when several clicks arrive at once', async () => {
    testSms.mockResolvedValue({ ok: true, messageId: 'hub-y' });
    const id = await school('race');
    testSms.mockClear();
    const outcomes = await Promise.allSettled(Array.from({ length: 9 }, () => sms.sendTest(id, actor(owner))));
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(5);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(4);
    expect(testSms).toHaveBeenCalledTimes(5);
  });

  it("does not count another school's tests against this one", async () => {
    testSms.mockResolvedValue({ ok: true, messageId: 'hub-z' });
    const id = await school('other');
    await expect(sms.sendTest(id, actor(owner))).resolves.toMatchObject({ ok: true });
  });

  it('rejects a request whose school context does not match the signed-in school', () => {
    const controller = new SchoolSmsController(sms);
    expect(() => controller.test({ id: 'x', organizationId: 'org-1' } as School, 'org-2', actor(owner))).toThrow(ForbiddenException);
  });
});
