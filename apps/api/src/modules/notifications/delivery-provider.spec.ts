import { describe, expect, it, vi } from 'vitest';
import {
  advancesDelivery,
  DeliveryProvider,
  deliveryPayload,
  ghanaPhone,
} from './delivery-provider.js';
const config = {
  NOTIFICATION_DELIVERY_ENABLED: 'true',
  RESEND_API_KEY: 'test-only',
  RESEND_FROM_EMAIL: 'alerts@example.test',
  RESEND_WEBHOOK_SECRET: 'test-only',
  HUBTEL_CLIENT_ID: 'platform-id',
  HUBTEL_CLIENT_SECRET: 'platform-secret',
  HUBTEL_SENDER_ID: 'Platform',
  HUBTEL_SMS_BASE_URL: 'https://sms.hubtel.com/v1/messages',
};
const schoolSms = {
  clientId: 'test-id',
  clientSecret: 'test-secret',
  senderId: 'SchoolHub',
  apiBaseUrl: 'https://smsc.hubtel.com/v1/messages' as const,
};
const email = deliveryPayload(
  'EMAIL',
  'user@example.test',
  'alerts@example.test',
  'https://portal.example.test',
);
const sms = deliveryPayload(
  'SMS',
  '+233241234567',
  'SchoolHub',
  'https://portal.example.test',
);
describe('notification provider contracts', () => {
  it('requires the global switch, email signing secret, and valid sender configuration', () => {
    expect(new DeliveryProvider(fetch, {}).configured('EMAIL')).toBe(false);
    expect(new DeliveryProvider(fetch, config).configured('EMAIL')).toBe(true);
    expect(
      new DeliveryProvider(fetch, {
        ...config,
        RESEND_WEBHOOK_SECRET: '',
      }).configured('EMAIL'),
    ).toBe(false);
    expect(
      new DeliveryProvider(fetch, {
        ...config,
        HUBTEL_SENDER_ID: 'Unapproved sender',
      }).configured('SMS'),
    ).toBe(false);
  });
  it('does not use platform environment credentials for school SMS', async () => {
    const request = vi.fn();
    const provider = new DeliveryProvider(request, config);
    expect(provider.configured('SMS')).toBe(false);
    expect(await provider.send('SMS', 'unscoped', sms)).toEqual({
      state: 'FAILED',
      reason: 'SCHOOL_SMS_ACCOUNT_REQUIRED',
    });
    expect(request).not.toHaveBeenCalled();
  });
  it('rejects a sender from another school before contacting Hubtel', async () => {
    const request = vi.fn();
    const provider = new DeliveryProvider(request, config);
    expect(
      (
        await provider.send('SMS', 'mismatch', sms, {
          ...schoolSms,
          senderId: 'OtherSchool',
        })
      ).state,
    ).toBe('FAILED');
    expect(request).not.toHaveBeenCalled();
  });
  it('normalizes Ghana mobile numbers and rejects short, foreign and injected contacts', () => {
    expect(ghanaPhone('024 123 4567')).toBe('+233241234567');
    expect(ghanaPhone('233541234567')).toBe('+233541234567');
    for (const value of [
      '+12025550123',
      '123',
      '+233241234567;bad',
      '02412345678',
    ])
      expect(ghanaPhone(value)).toBeNull();
  });
  it('sends only a generic portal reminder with a stable email idempotency key', async () => {
    const request = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: 'email-1' }), { status: 200 }),
      );
    const provider = new DeliveryProvider(request, config);
    expect(await provider.send('EMAIL', 'delivery-1', email)).toEqual({
      state: 'ACCEPTED',
      messageId: 'email-1',
    });
    await provider.send('EMAIL', 'delivery-1', email);
    expect(request.mock.calls[0][1].body).toBe(request.mock.calls[1][1].body);
    expect(request.mock.calls[0][1].headers).toEqual(
      request.mock.calls[1][1].headers,
    );
    const [url, init] = request.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers['Idempotency-Key']).toBe('schoolhub/delivery-1');
    expect(JSON.parse(init.body)).toMatchObject({
      to: ['user@example.test'],
      text: expect.stringContaining(
        'https://portal.example.test/notifications',
      ),
    });
    expect(sms.text.length).toBeLessThan(160);
    expect(/^[\x20-\x7e]+$/.test(sms.text)).toBe(true);
  });
  it('uses authenticated Hubtel JSON sending and polling, and validates the returned ID', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { messageId: 'sms-1' } }), {
          status: 201,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { messageId: 'sms-1', status: 'Delivered' } }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { messageId: 'different', status: 'Delivered' },
          }),
        ),
      );
    const provider = new DeliveryProvider(request, config);
    expect(await provider.send('SMS', 'delivery-1', sms, schoolSms)).toEqual({
      state: 'ACCEPTED',
      messageId: 'sms-1',
    });
    expect(request.mock.calls[0][0]).toBe(
      'https://smsc.hubtel.com/v1/messages/send',
    );
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
      from: 'SchoolHub',
      to: '+233241234567',
      content: sms.text,
    });
    expect(await provider.smsStatus('sms-1', schoolSms)).toBe('DELIVERED');
    expect(await provider.smsStatus('sms-1', schoolSms)).toBe('UNKNOWN');
    expect(request.mock.calls[1][1].headers.Authorization).toBe(
      'Basic ' + Buffer.from('test-id:test-secret').toString('base64'),
    );
  });
  it.each([500, 502])(
    'never blindly retries uncertain SMS HTTP %s',
    async (status) => {
      const request = vi.fn().mockResolvedValue(new Response('{}', { status }));
      const provider = new DeliveryProvider(request, config);
      expect((await provider.send('SMS', 'd', sms, schoolSms)).state).toBe(
        'UNKNOWN',
      );
      expect((await provider.send('EMAIL', 'd', email)).state).toBe('RETRY');
    },
  );
  it('distinguishes rate limits, rejection, malformed success and network uncertainty', async () => {
    for (const [status, state] of [
      [429, 'RETRY'],
      [400, 'FAILED'],
      [201, 'UNKNOWN'],
    ] as const) {
      const request = vi.fn().mockResolvedValue(new Response('{}', { status }));
      expect(
        (
          await new DeliveryProvider(request, config).send(
            'SMS',
            'd',
            sms,
            schoolSms,
          )
        ).state,
      ).toBe(state);
    }
    const request = vi.fn().mockRejectedValue(new Error('timeout'));
    const provider = new DeliveryProvider(request, config);
    expect((await provider.send('SMS', 'd', sms, schoolSms)).state).toBe(
      'UNKNOWN',
    );
    expect((await provider.send('EMAIL', 'd', email)).state).toBe('RETRY');
  });
  it('rejects arbitrary endpoint overrides without making a request', async () => {
    const request = vi.fn();
    const provider = new DeliveryProvider(request, {
      ...config,
      HUBTEL_SMS_BASE_URL: 'https://evil.example/v1/messages',
    });
    expect(
      (
        await provider.send('SMS', 'd', sms, {
          ...schoolSms,
          apiBaseUrl: 'https://evil.example/v1/messages',
        } as never)
      ).state,
    ).toBe('UNKNOWN');
    expect(provider.configured('SMS')).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
  it.each([401, 403, 422, 429, 500])('retains safe Resend rejection metadata for HTTP %s without returning provider text', async (status) => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: 'validation_error', message: 'private-recipient@example.test https://private.test/verify?token=secret', detail: 'secret-key' }), { status }));
    const result = await new DeliveryProvider(request, config).send('EMAIL', 'verification', email);
    expect(result).toMatchObject({ providerStatus: status, providerCode: 'validation_error' });
    expect(JSON.stringify(result)).not.toMatch(/private|secret/);
  });
  it('discards unrecognized error codes and handles non-JSON Resend rejections', async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ name: 'secret-token', message: 'secret-body' }), { status: 403 })).mockResolvedValueOnce(new Response('<html>secret-body</html>', { status: 502 }));
    const provider = new DeliveryProvider(request, config);
    expect(await provider.send('EMAIL', 'verification', email)).toEqual({ state: 'FAILED', reason: 'PROVIDER_REJECTED', providerStatus: 403 });
    expect(await provider.send('EMAIL', 'verification', email)).toEqual({ state: 'RETRY', reason: 'PROVIDER_UNCERTAIN', providerStatus: 502 });
  });
  it('does not downgrade delivery receipts on delayed or replayed events', () => {
    expect(advancesDelivery('DELIVERED', 'ACCEPTED')).toBe(false);
    expect(advancesDelivery('DELIVERED', 'DELAYED')).toBe(false);
    expect(advancesDelivery('BOUNCED', 'DELIVERED')).toBe(false);
    expect(advancesDelivery('DELIVERED', 'COMPLAINED')).toBe(true);
    expect(advancesDelivery('UNKNOWN', 'DELIVERED')).toBe(true);
  });

  describe('testSms', () => {
    const ok = () => new Response(JSON.stringify({ status: 0, data: { messageId: 'hub-123' } }), { status: 201 });
    it('sends the same request a real alert would, from the school sender ID, and returns the message ID', async () => {
      const request = vi.fn().mockResolvedValue(ok());
      const result = await new DeliveryProvider(request, {}).testSms(schoolSms, '+233241234567', 'hello');
      expect(result).toEqual({ ok: true, messageId: 'hub-123' });
      const [url, init] = request.mock.calls[0]!;
      expect(url).toBe('https://smsc.hubtel.com/v1/messages/send');
      expect(init.method).toBe('POST');
      expect(init.redirect).toBe('error');
      expect(init.headers.Authorization).toBe('Basic ' + Buffer.from('test-id:test-secret').toString('base64'));
      expect(JSON.parse(init.body)).toEqual({ from: 'SchoolHub', to: '+233241234567', content: 'hello' });
    });
    it('does not need the platform delivery switch or platform credentials', async () => {
      const request = vi.fn().mockResolvedValue(ok());
      expect((await new DeliveryProvider(request, {}).testSms(schoolSms, '+233241234567', 'x')).ok).toBe(true);
    });
    it.each([
      [401, 'CREDENTIALS_REJECTED'],
      [403, 'CREDENTIALS_REJECTED'],
      [400, 'REJECTED'],
      [402, 'REJECTED'],
      [422, 'REJECTED'],
      [429, 'RATE_LIMITED'],
      [500, 'PROVIDER_ERROR'],
      [503, 'PROVIDER_ERROR'],
    ])('explains an HTTP %i as %s and keeps only the status', async (status, code) => {
      const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'to +233241234567 secret-echo' }), { status }));
      const result = await new DeliveryProvider(request, {}).testSms(schoolSms, '+233241234567', 'x');
      expect(result).toEqual({ ok: false, code, providerStatus: status });
      expect(JSON.stringify(result)).not.toContain('secret-echo');
    });
    it('reports a reply without a message ID as unclear, not as sent', async () => {
      const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200 }));
      expect(await new DeliveryProvider(request, {}).testSms(schoolSms, '+233241234567', 'x')).toEqual({ ok: false, code: 'BAD_RESPONSE' });
    });
    // The shapes in Hubtel's SMS API reference.
    const documented = { rate: 0.0246, messageId: 'fab43849', status: 0, networkId: '62002', clientReference: null, statusDescription: 'request submitted successfully' };
    const reply = (body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 201 }));
    it("reads the message ID from Hubtel's flat reply, for tests and real alerts", async () => {
      expect(await new DeliveryProvider(reply(documented), {}).testSms(schoolSms, '+233241234567', 'x')).toEqual({ ok: true, messageId: 'fab43849' });
      expect(await new DeliveryProvider(reply(documented), {}).send('SMS', 'id', { from: schoolSms.senderId, to: '+233241234567', text: 'x' }, schoolSms)).toEqual({ state: 'ACCEPTED', messageId: 'fab43849' });
    });
    it('treats a non-zero Hubtel status as a refusal even on HTTP 201', async () => {
      const refusal = { status: 2, statusDescription: 'invalid source address' };
      expect(await new DeliveryProvider(reply(refusal), {}).testSms(schoolSms, '+233241234567', 'x')).toEqual({ ok: false, code: 'REJECTED', providerStatus: 201 });
      expect(await new DeliveryProvider(reply(refusal), {}).send('SMS', 'id', { from: schoolSms.senderId, to: '+233241234567', text: 'x' }, schoolSms)).toEqual({ state: 'FAILED', reason: 'PROVIDER_REJECTED' });
    });
    it('reads a flat delivery status reply', async () => {
      const request = reply({ messageId: 'fab43849', status: 'Delivered' });
      expect(await new DeliveryProvider(request, {}).smsStatus('fab43849', schoolSms)).toBe('DELIVERED');
    });
    it('reports a network failure, a timeout or a redirect as unreachable', async () => {
      const request = vi.fn().mockRejectedValue(new Error('boom'));
      expect(await new DeliveryProvider(request, {}).testSms(schoolSms, '+233241234567', 'x')).toEqual({ ok: false, code: 'UNREACHABLE' });
    });
    it('refuses an address that is not Hubtel and never makes the request', async () => {
      const request = vi.fn();
      const result = await new DeliveryProvider(request, {}).testSms({ ...schoolSms, apiBaseUrl: 'https://evil.example/v1/messages' as never }, '+233241234567', 'x');
      expect(result).toEqual({ ok: false, code: 'INVALID_ENDPOINT' });
      expect(request).not.toHaveBeenCalled();
    });
  });
});
