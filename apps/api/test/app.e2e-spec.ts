import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

const url = process.env.TEST_DATABASE_URL ?? '';
const enabled = /test/i.test((() => { try { return new URL(url).pathname; } catch { return ''; } })());

describe.skipIf(!enabled)('application boot (e2e)', { timeout: 60000 }, () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BETTER_AUTH_SECRET ??= 'app-e2e-secret-0123456789abcdef0123456789';
    process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
    process.env.WEB_ORIGIN ??= 'http://localhost:5173';
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => { await app?.close(); });

  it('answers the liveness probe', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
  });
});
