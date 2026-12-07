import Fastify, { type FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import jwt from '@fastify/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  admin: { findUnique: vi.fn() },
  auditLog: { count: vi.fn(async () => 0), create: vi.fn(async () => ({})) },
  $queryRaw: vi.fn(),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPendingConfession: vi.fn(),
  createPublishedConfession: vi.fn(),
  readAutoPublish: vi.fn(async () => false),
  PUBLISHING_SETTING_ID: 'publishing',
  Prisma: { join: (values: unknown[]) => values },
}));

vi.mock('../apps/api/src/env.js', () => ({
  env: {
    PORT: 4000,
    DATABASE_URL: 'postgresql://placeholder:placeholder@localhost:5432/placeholder',
    JWT_SECRET: 'test-jwt-secret-long-enough',
    ADMIN_ORIGIN: 'http://localhost:5173',
    APP_ORIGINS: ['http://localhost:3000'],
    TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN',
    TELEGRAM_WEBHOOK_SECRET: 'test-webhook',
    CHANNEL_ID: '',
    DISCUSSION_GROUP_ID: '',
    ADMIN_URL: 'https://example.test/admin',
    ADMIN_TELEGRAM_IDS: [],
  },
}));

import { authRoutes, resetLoginLimiter } from '../apps/api/src/routes/auth';
import { identityFrom } from '../apps/api/src/requestIdentity';
import { buildApp } from '../apps/api/src/server';

describe('API security hardening', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    resetLoginLimiter();
    prismaMock.admin.findUnique.mockReset();
    prismaMock.$queryRaw.mockReset().mockResolvedValue([]);
    app = Fastify();
    await app.register(jwt, { secret: 'test-jwt-secret-long-enough' });
    await app.register(authRoutes, { prefix: '/api/v1/auth' });
  });

  afterEach(async () => {
    await app.close();
  });

  it('rate-limits repeated failed staff login attempts and clears on valid login', async () => {
    const hash = bcrypt.hashSync('correct-horse-battery', 4);
    prismaMock.admin.findUnique.mockResolvedValue({
      id: 'admin-1',
      username: 'admin',
      passwordHash: hash,
      role: 'super_admin',
      isActive: true,
    });

    for (let i = 0; i < 8; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'admin', password: 'wrong-password' },
      });
      expect(res.statusCode).toBe(401);
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: 'correct-horse-battery' },
    });
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    resetLoginLimiter();
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: 'correct-horse-battery' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().token).toBeTypeOf('string');
  });

  it('rejects short anonymous IDs and refuses fallback when Telegram initData is invalid', () => {
    expect(identityFrom({ headers: { 'x-anonymous-id': 'short' } })).toBeNull();
    expect(identityFrom({ headers: { 'x-anonymous-id': 'valid-anon-id-1234' } })).toMatchObject({
      isTelegram: false,
    });
    expect(
      identityFrom({
        headers: {
          'x-telegram-init-data': 'user=%7B%22id%22%3A1%7D&hash=deadbeef',
          'x-anonymous-id': 'valid-anon-id-1234',
        },
      }),
    ).toBeNull();
  });

  it('adds security headers and no-store on sensitive endpoints', async () => {
    const fullApp = await buildApp();
    try {
      const res = await fullApp.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
      });
      expect(res.statusCode).toBe(401);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(res.headers['cache-control']).toBe('no-store');
    } finally {
      await fullApp.close();
    }
  });
});
