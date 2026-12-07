import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  admin: { findUnique: vi.fn() },
  auditLog: { count: vi.fn(), create: vi.fn() },
  confession: { findUnique: vi.fn() },
  comment: { findUnique: vi.fn() },
  user: { upsert: vi.fn() },
  report: { create: vi.fn(), count: vi.fn() },
}));
const notifyMock = vi.hoisted(() => ({ notifyAdminsNewReport: vi.fn(async () => undefined) }));

vi.mock('@dbu/database', () => ({ prisma: prismaMock, Prisma: {} }));
vi.mock('../apps/api/src/env.js', () => ({
  env: { JWT_SECRET: 'test', TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_IDS: [], ADMIN_URL: 'https://example.test/admin' },
}));
vi.mock('../apps/api/src/notify.js', () => notifyMock);
vi.mock('../apps/api/src/telegramAuth.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../apps/api/src/telegramAuth.js')>()),
  verifyInitData: (raw: string) =>
    raw.startsWith('tg:') ? { telegramId: BigInt(raw.slice(3)), language: 'en', isTelegram: true } : null,
}));

import { authRoutes, resetLoginLimiter } from '../apps/api/src/routes/auth';
import { confessionRoutes } from '../apps/api/src/routes/confessions';
import { adminAlertMessages } from '../apps/api/src/adminAlerts';
import { logSerializers } from '../apps/api/src/logging';

beforeEach(() => {
  vi.clearAllMocks();
  resetLoginLimiter();
  prismaMock.auditLog.count.mockResolvedValue(0);
  prismaMock.confession.findUnique.mockResolvedValue({ status: 'published', confessionNumber: 3 });
  prismaMock.user.upsert.mockResolvedValue({ id: 'u1' });
  prismaMock.report.count.mockResolvedValue(0);
  prismaMock.report.create.mockResolvedValue({ id: 'r1', status: 'open', createdAt: new Date() });
});

describe('sign-in guessing', () => {
  async function app() {
    const server = Fastify();
    await server.register(jwt, { secret: 'test' });
    await server.register(authRoutes, { prefix: '/auth' });
    return server;
  }
  const login = (server: Awaited<ReturnType<typeof app>>, password: string) =>
    server.inject({ method: 'POST', url: '/auth/login', payload: { username: 'Boss', password } });

  it('records a failure where every server instance can count it', async () => {
    prismaMock.admin.findUnique.mockResolvedValue(null);
    await login(await app(), 'wrong-password');
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { action: 'login_failed', entity: 'admin_login', entityId: 'boss' },
    });
  });

  it('refuses even the right password after many failures on other instances', async () => {
    prismaMock.auditLog.count.mockResolvedValue(20);
    prismaMock.admin.findUnique.mockResolvedValue({ id: 'a', username: 'Boss', role: 'admin', isActive: true, passwordHash: bcrypt.hashSync('right-password', 4) });
    const res = await login(await app(), 'right-password');
    expect(res.statusCode).toBe(429);
  });
});

describe('report flooding', () => {
  async function report(headers: Record<string, string>) {
    const server = Fastify();
    await server.register(confessionRoutes, { prefix: '/c' });
    return server.inject({ method: 'POST', url: '/c/11111111-1111-4111-8111-111111111111/report', headers, payload: { reason: 'spam' } });
  }

  it('stops one person after five reports in ten minutes', async () => {
    prismaMock.report.count.mockResolvedValue(5);
    const res = await report({ 'x-telegram-init-data': 'tg:5' });
    expect(res.statusCode).toBe(429);
    expect(prismaMock.report.create).not.toHaveBeenCalled();
    expect(notifyMock.notifyAdminsNewReport).not.toHaveBeenCalled();
  });

  it('pings admins about a web visitor’s report only when the post had none open', async () => {
    const web = { 'x-anonymous-id': 'made-up-device-id' };
    // First count: this reporter's recent reports. Second: open reports on the post, the new one included.
    prismaMock.report.count.mockResolvedValueOnce(0).mockResolvedValueOnce(4);
    expect((await report(web)).statusCode).toBe(201);
    expect(notifyMock.notifyAdminsNewReport).not.toHaveBeenCalled();

    prismaMock.report.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    await report(web);
    expect(notifyMock.notifyAdminsNewReport).toHaveBeenCalledTimes(1);
  });
});

describe('privacy', () => {
  it('leaves the sender’s Telegram identity out of a moderator’s alert', () => {
    const messages = adminAlertMessages({
      confessionId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      createdAt: new Date('2026-12-05T19:41:00Z'),
      content: 'A confession.',
      language: 'en',
      category: null,
      source: 'miniapp',
      status: 'pending',
      number: null,
      media: null,
      waiting: 1,
      openReports: 0,
      author: {
        userId: 'user-1',
        shownAs: 'Quiet Cedar 214',
        telegramId: 123456789n,
        username: 'abebe',
        name: 'Abebe Kebede',
        joinedAt: new Date('2026-11-02T08:00:00Z'),
        banned: false,
        posts: { total: 1, published: 0, rejected: 0, removed: 0, waiting: 1 },
        reactions: 0,
      },
      consoleUrl: 'https://example.test/admin',
      hideIdentity: true,
    });
    const everything = JSON.stringify(messages);
    expect(everything).not.toMatch(/abebe|kebede|123456789|mod:usr/i);
    expect(everything).toContain('Quiet Cedar 214');
    expect(everything).toContain('mod:pub:');
  });

  it('keeps visitors’ addresses out of the request log', () => {
    const logged = logSerializers.req({ method: 'POST', url: '/api/v1/confessions', ip: '203.0.113.9', socket: { remoteAddress: '203.0.113.9' } } as never);
    expect(logged).toEqual({ method: 'POST', url: '/api/v1/confessions' });
  });
});
