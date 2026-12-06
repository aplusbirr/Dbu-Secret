import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
  confession: { findUnique: vi.fn(), create: vi.fn() },
  category: { findUnique: vi.fn() },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  createPublishedConfession: vi.fn(),
}));
const notifyMock = vi.hoisted(() => ({
  notifyAdminsNewSubmission: vi.fn(),
  notifyAdminsNewReport: vi.fn(async () => undefined),
  notifyComment: vi.fn(async () => undefined),
  notifyReceived: vi.fn(),
  notifyNewConfessionToUsers: vi.fn(),
  notifyPublished: vi.fn(),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: prismaMock.createPublishedConfession,
  Prisma: { join: (values: unknown[]) => values },
}));
vi.mock('../apps/api/src/env.js', () => ({
  env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_IDS: [], ADMIN_URL: 'https://example.test/admin' },
}));
vi.mock('../apps/api/src/notify.js', () => notifyMock);
// "tg:<id>" stands in for initData that Telegram signed for that account.
vi.mock('../apps/api/src/telegramAuth.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../apps/api/src/telegramAuth.js')>()),
  verifyInitData: (raw: string) =>
    raw.startsWith('tg:') ? { telegramId: BigInt(raw.slice(3)), language: 'en', isTelegram: true } : null,
}));

import { backgroundMode, inBackground } from '../apps/api/src/background';
import { confessionRoutes } from '../apps/api/src/routes/confessions';

// The key Vercel's runtime uses for the current request's context.
const REQUEST_CONTEXT = Symbol.for('@vercel/request-context');
const globals = globalThis as unknown as Record<symbol, unknown>;

function simulateVercel() {
  const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();
  globals[REQUEST_CONTEXT] = { get: () => ({ waitUntil }) };
  return waitUntil;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => {
  delete globals[REQUEST_CONTEXT];
  vi.unstubAllEnvs();
});

describe('inBackground', () => {
  it('asks Vercel to keep the function running until the work settles', async () => {
    const waitUntil = simulateVercel();
    const work = deferred();
    inBackground(work.promise);

    expect(waitUntil).toHaveBeenCalledTimes(1);
    let settled = false;
    const handed = waitUntil.mock.calls[0][0].then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    work.resolve();
    await handed;
    expect(settled).toBe(true);
  });

  it('logs a failure instead of leaving an unhandled rejection', async () => {
    const waitUntil = simulateVercel();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    inBackground(Promise.reject(new Error('Telegram is unreachable')));
    await expect(waitUntil.mock.calls[0][0]).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('[background] Telegram is unreachable');
  });

  it('reports which way background work is kept alive', () => {
    expect(backgroundMode()).toBe('in-process');
    simulateVercel();
    expect(backgroundMode()).toBe('wait-until');
  });

  it('lets the work run by itself outside Vercel', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const work = vi.fn(async () => 'sent');
    inBackground(work());
    await Promise.resolve();
    expect(work).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('Telegram messages after a submission', () => {
  beforeEach(() => {
    prismaMock.$queryRaw.mockResolvedValue([]);
    prismaMock.$executeRaw.mockResolvedValue(1);
    prismaMock.user.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.user.upsert.mockResolvedValue({ id: 'user-1', telegramId: 2001n, language: 'en', isBanned: false });
    prismaMock.confession.findUnique.mockResolvedValue(null);
    prismaMock.category.findUnique.mockResolvedValue(null);
    prismaMock.createPublishedConfession.mockImplementation(async (data: { id: string; content: string }) => ({
      confession: {
        id: data.id,
        content: data.content,
        authorId: 'private-author-id',
        status: 'published',
        createdAt: new Date('2026-12-05T10:00:00Z'),
      },
      number: 42,
    }));
  });

  it('publishes immediately and hands author and subscriber notifications to Vercel', async () => {
    const waitUntil = simulateVercel();
    const telegram = deferred();
    notifyMock.notifyPublished.mockReturnValue(telegram.promise);
    notifyMock.notifyNewConfessionToUsers.mockReturnValue(telegram.promise);

    const server = Fastify();
    await server.register(confessionRoutes, { prefix: '/api/v1/confessions' });
    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions',
      headers: { 'x-telegram-init-data': 'tg:2001' },
      payload: { content: 'A confession long enough to pass validation.', language: 'en' },
    });

    // The reply went out while Telegram had not answered yet.
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'published', confessionNumber: 42 });
    expect(res.json()).not.toHaveProperty('authorId');
    expect(notifyMock.notifyPublished).toHaveBeenCalledTimes(1);
    expect(notifyMock.notifyNewConfessionToUsers).toHaveBeenCalledTimes(1);
    expect(notifyMock.notifyAdminsNewSubmission).not.toHaveBeenCalled();
    expect(waitUntil).toHaveBeenCalledTimes(2);

    telegram.resolve();
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
  });
});
