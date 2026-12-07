import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  schoolHubtelConnectionSchema,
  type SchoolHubtelConnectionInput,
} from '@schoolhub/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { writeAudit, type AuditActor } from '../../common/audit/audit.js';
import {
  canEncryptSchoolSms,
  canReadSchoolSms,
  decryptSchoolSms,
  encryptSchoolSms,
} from './school-sms-crypto.js';
import {
  DeliveryProvider,
  ghanaPhone,
  type SmsTestFailure,
  type SmsTestResult,
} from './delivery-provider.js';
/** One short segment, so a test costs the same as a real alert. */
const TEST_SMS_TEXT = 'SchoolHub: test message. Your school SMS account is working.';
/** A test spends the school's own Hubtel credit, so it is capped per school. */
const TEST_LIMIT_PER_HOUR = 5;
const FAILURE_MESSAGES: Record<SmsTestFailure, (status?: number) => string> = {
  INVALID_ENDPOINT: () =>
    'The saved Hubtel address is not valid. Reconnect the account and choose one of the listed addresses.',
  CREDENTIALS_REJECTED: (status) =>
    `Hubtel rejected the Client ID or Client secret (HTTP ${status}). Check them in your Hubtel dashboard and reconnect the account.`,
  REJECTED: (status) =>
    `Hubtel did not accept the message (HTTP ${status}). Check that the sender ID is approved on your Hubtel account and that the account has credit.`,
  RATE_LIMITED: () => 'Hubtel is limiting requests right now. Wait a minute and try again.',
  PROVIDER_ERROR: (status) => `Hubtel had a problem on its side (HTTP ${status}). Try again shortly.`,
  BAD_RESPONSE: () =>
    'Hubtel replied, but not with a message ID, so it is unclear whether the message was sent. Check your Hubtel dashboard before trying again.',
  UNREACHABLE: () =>
    'Could not reach Hubtel, or it did not answer in time. The message may or may not have been sent. Check your Hubtel dashboard before trying again.',
};
/** "+233 ••••••567": enough to recognise your own number, not enough to reveal it. */
export const maskPhone = (phone: string) => '+233 ' + '•'.repeat(6) + phone.slice(-3);
export async function storeSchoolSmsConnection(
  tx: Prisma.TransactionClient,
  schoolId: string,
  actor: AuditActor,
  input: SchoolHubtelConnectionInput,
) {
  if (!canEncryptSchoolSms())
    throw new ServiceUnavailableException(
      'School SMS encryption is not configured. Contact the platform administrator.',
    );
  const data = schoolHubtelConnectionSchema.parse(input);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('school-sms'),hashtext(${schoolId}))`;
  if (!(await tx.school.count({ where: { id: schoolId } })))
    throw new NotFoundException('School not found.');
  const id = 'sms_' + randomUUID();
  await tx.schoolSmsConnection.updateMany({
    where: { schoolId, retiredAt: null },
    data: { retiredAt: new Date() },
  });
  await tx.schoolSmsConnection.create({
    data: {
      id,
      schoolId,
      senderId: data.senderId,
      apiBaseUrl: data.apiBaseUrl,
      clientIdHint: '••••' + data.clientId.slice(-4),
      encryptedCredentials: encryptSchoolSms(schoolId, id, {
        clientId: data.clientId,
        clientSecret: data.clientSecret,
      }),
    },
  });
  await tx.schoolNotificationSettings.upsert({
    where: { schoolId },
    create: { schoolId, smsConnectionId: id },
    update: { smsConnectionId: id, smsEnabled: false },
  });
  await writeAudit(tx, actor, {
    action: 'UPDATE',
    entityType: 'school.sms.connected',
    entityId: id,
    schoolId,
    newValues: {
      senderId: data.senderId,
      apiBaseUrl: data.apiBaseUrl,
      schoolFunded: true,
    },
  });
  return { success: true };
}
@Injectable()
export class SchoolSmsService {
  /** What actually talks to Hubtel; replaced in tests. */
  transport: { testSms(sms: SchoolHubtelConnectionInput, to: string, text: string): Promise<SmsTestResult> } =
    new DeliveryProvider();
  constructor(private readonly prisma: PrismaService) {}
  encryptionReady() {
    return canReadSchoolSms();
  }
  async resolve(
    schoolId: string,
    id: string | null | undefined,
    db: Pick<Prisma.TransactionClient, 'schoolSmsConnection'> = this.prisma
      .client,
  ) {
    if (!id) return null;
    const row = await db.schoolSmsConnection.findFirst({
      where: { id, schoolId, revokedAt: null },
      select: { encryptedCredentials: true, senderId: true, apiBaseUrl: true },
    });
    if (!row?.encryptedCredentials) return null;
    const auth = decryptSchoolSms(schoolId, id, row.encryptedCredentials);
    const parsed = auth
      ? schoolHubtelConnectionSchema.safeParse({
          ...auth,
          senderId: row.senderId,
          apiBaseUrl: row.apiBaseUrl,
        })
      : null;
    return parsed?.success ? parsed.data : null;
  }
  async status(schoolId: string) {
    if (!(await this.prisma.client.school.count({ where: { id: schoolId } })))
      throw new NotFoundException('School not found.');
    const settings =
      await this.prisma.client.schoolNotificationSettings.findUnique({
        where: { schoolId },
        select: { smsConnectionId: true },
      });
    const row = settings?.smsConnectionId
      ? await this.prisma.client.schoolSmsConnection.findFirst({
          where: { id: settings.smsConnectionId, schoolId, revokedAt: null },
          select: {
            id: true,
            senderId: true,
            clientIdHint: true,
            apiBaseUrl: true,
            createdAt: true,
            encryptedCredentials: true,
          },
        })
      : null;
    return {
      configured: !!row?.encryptedCredentials,
      ready: !!(await this.resolve(schoolId, row?.id)),
      encryptionReady: canEncryptSchoolSms(),
      senderId: row?.senderId ?? null,
      clientIdHint: row?.clientIdHint ?? null,
      apiBaseUrl: row?.apiBaseUrl ?? 'https://sms.hubtel.com/v1/messages',
      updatedAt: row?.createdAt ?? null,
      billing: 'SCHOOL_HUBTEL_ACCOUNT' as const,
    };
  }
  async save(
    schoolId: string,
    actor: AuditActor,
    input: SchoolHubtelConnectionInput,
  ) {
    await this.prisma.client.$transaction((tx) =>
      storeSchoolSmsConnection(tx, schoolId, actor, input),
    );
    return this.status(schoolId);
  }
  /**
   * Sends one message through the school's saved Hubtel account to the signed-in administrator's own
   * mobile number, so a bad Client ID, secret or sender ID shows up now and not when a real alert fails.
   * It never takes a number from the request, is capped per school per hour, and is audited without
   * the number or any secret.
   */
  async sendTest(schoolId: string, actor: AuditActor) {
    const profile = await this.prisma.client.userProfile.findUnique({
      where: { userId: actor.id },
      select: { phone: true },
    });
    const to = ghanaPhone(profile?.phone ?? '');
    if (!to)
      throw new BadRequestException(
        'Add a Ghana mobile number to your profile first. The test message is sent to your own number.',
      );
    const settings = await this.prisma.client.schoolNotificationSettings.findUnique({
      where: { schoolId },
      select: { smsConnectionId: true },
    });
    const account = await this.resolve(schoolId, settings?.smsConnectionId);
    if (!account || !settings?.smsConnectionId)
      throw new BadRequestException('Connect a Hubtel account before sending a test message.');
    const connectionId = settings.smsConnectionId;

    // Reserve one of this hour's attempts before sending, under a lock so two clicks cannot both pass.
    await this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('school-sms-test'),hashtext(${schoolId}))`;
      const recent = await tx.auditLog.count({
        where: {
          schoolId,
          entityType: 'school.sms.test.requested',
          createdAt: { gte: new Date(Date.now() - 3600000) },
        },
      });
      if (recent >= TEST_LIMIT_PER_HOUR)
        throw new HttpException(
          `Test messages are limited to ${TEST_LIMIT_PER_HOUR} an hour for each school. Try again later.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      await writeAudit(tx, actor, {
        action: 'CREATE',
        entityType: 'school.sms.test.requested',
        entityId: connectionId,
        schoolId,
        newValues: { senderId: account.senderId },
      });
    });

    const result = await this.transport.testSms(account, to, TEST_SMS_TEXT);
    await writeAudit(this.prisma.client, actor, {
      action: 'CREATE',
      entityType: 'school.sms.test.result',
      entityId: connectionId,
      schoolId,
      newValues: result.ok
        ? { ok: true }
        : { ok: false, code: result.code, providerStatus: result.providerStatus ?? null },
    });
    const sentTo = maskPhone(to);
    return result.ok
      ? { ok: true as const, sentTo, messageId: result.messageId, senderId: account.senderId }
      : {
          ok: false as const,
          sentTo,
          code: result.code,
          providerStatus: result.providerStatus ?? null,
          message: FAILURE_MESSAGES[result.code](result.providerStatus),
        };
  }
  async disconnect(schoolId: string, actor: AuditActor) {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('school-sms'),hashtext(${schoolId}))`;
      if (!(await tx.school.count({ where: { id: schoolId } })))
        throw new NotFoundException('School not found.');
      await tx.schoolNotificationSettings.upsert({
        where: { schoolId },
        create: { schoolId },
        update: { smsConnectionId: null, smsEnabled: false },
      });
      await tx.schoolSmsConnection.updateMany({
        where: { schoolId, revokedAt: null },
        data: {
          encryptedCredentials: null,
          revokedAt: new Date(),
          retiredAt: new Date(),
        },
      });
      await tx.notificationDelivery.updateMany({
        where: { schoolId, channel: 'SMS', status: 'PENDING' },
        data: { status: 'SUPPRESSED', reason: 'SMS_ACCOUNT_DISCONNECTED' },
      });
      await tx.notificationDelivery.updateMany({
        where: {
          schoolId,
          channel: 'SMS',
          status: { in: ['ACCEPTED', 'SENDING'] },
        },
        data: {
          status: 'UNKNOWN',
          reason: 'SMS_ACCOUNT_DISCONNECTED',
          nextPollAt: null,
        },
      });
      await writeAudit(tx, actor, {
        action: 'UPDATE',
        entityType: 'school.sms.disconnected',
        entityId: schoolId,
        schoolId,
      });
    });
    return { success: true };
  }
  async eraseRetired(now = new Date()) {
    await this.prisma.client.schoolSmsConnection.updateMany({
      where: {
        retiredAt: { lt: new Date(now.getTime() - 8 * 86400000) },
        encryptedCredentials: { not: null },
      },
      data: { encryptedCredentials: null },
    });
  }
}
