import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), updateMany: vi.fn(), upsert: vi.fn(), count: vi.fn() },
  confession: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn() },
  category: { findUnique: vi.fn() },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  createPublishedConfession: vi.fn(),
  createPendingConfession: vi.fn(),
  readAutoPublish: vi.fn(),
}));
const notifyMock = vi.hoisted(() => ({
  notifyAdminsNewSubmission: vi.fn(async () => undefined),
  notifyAdminsNewReport: vi.fn(async () => undefined),
  notifyComment: vi.fn(async () => undefined),
  notifyCommentPosted: vi.fn(async () => true),
  notifyReceived: vi.fn(async () => true),
  notifyNewConfessionToUsers: vi.fn(async () => undefined),
  notifyPublished: vi.fn(async () => true),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: prismaMock.createPublishedConfession,
  createPendingConfession: prismaMock.createPendingConfession,
  readAutoPublish: prismaMock.readAutoPublish,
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

import { confessionRoutes } from '../apps/api/src/routes/confessions';

const TEXT = 'A confession long enough to pass validation.';

async function server() {
  const app = Fastify();
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
  return app;
}

async function post(headers: Record<string, string>) {
  const app = await server();
  return app.inject({ method: 'POST', url: '/api/v1/confessions', headers, payload: { content: TEXT, language: 'en' } });
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.readAutoPublish.mockResolvedValue(false);
  prismaMock.$queryRaw.mockResolvedValue([]);
  prismaMock.user.count.mockResolvedValue(43);
  prismaMock.$executeRaw.mockResolvedValue(1);
  prismaMock.user.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.user.upsert.mockResolvedValue({ id: 'user-1', telegramId: 2001n, language: 'en', isBanned: false });
  prismaMock.confession.findUnique.mockResolvedValue(null);
  prismaMock.category.findUnique.mockResolvedValue(null);
  prismaMock.createPendingConfession.mockImplementation(async (data: { id: string; content: string }) => ({
    confession: { id: data.id, content: data.content, status: 'pending', createdAt: new Date('2026-12-06T09:00:00Z') },
  }));
  prismaMock.createPublishedConfession.mockImplementation(async (data: { id: string; content: string }) => ({
    confession: { id: data.id, content: data.content, status: 'published', createdAt: new Date('2026-12-06T09:00:00Z') },
    number: 42,
  }));
  prismaMock.confession.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...data,
    createdAt: new Date('2026-12-06T09:00:00Z'),
  }));
});

describe('sending a confession while Auto-post is off or on', () => {
  it("holds a Telegram user's confession for approval while Auto-post is off", async () => {
    const res = await post({ 'x-telegram-init-data': 'tg:2001' });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'pending', confessionNumber: null });
    expect(prismaMock.createPendingConfession).toHaveBeenCalledWith(expect.objectContaining({ authorId: 'user-1', content: TEXT }));
    expect(prismaMock.createPublishedConfession).not.toHaveBeenCalled();
    expect(notifyMock.notifyNewConfessionToUsers).not.toHaveBeenCalled();
    expect(notifyMock.notifyPublished).not.toHaveBeenCalled();
    expect(notifyMock.notifyReceived).toHaveBeenCalledWith({ telegramId: 2001n, language: 'en' });
    expect(notifyMock.notifyAdminsNewSubmission).toHaveBeenCalledWith({ confessionId: expect.any(String), source: 'miniapp' });
  });

  it("publishes a Telegram user's confession at once while Auto-post is on", async () => {
    prismaMock.readAutoPublish.mockResolvedValue(true);

    const res = await post({ 'x-telegram-init-data': 'tg:2001' });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'published', confessionNumber: 42 });
    expect(prismaMock.createPublishedConfession).toHaveBeenCalled();
    expect(prismaMock.createPendingConfession).not.toHaveBeenCalled();
  });

  it("keeps a browser visitor's confession waiting even while Auto-post is on", async () => {
    prismaMock.readAutoPublish.mockResolvedValue(true);

    const res = await post({ 'x-anonymous-id': 'browser-device-1' });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'pending', confessionNumber: null });
    expect(prismaMock.confession.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'pending' }),
    }));
    expect(prismaMock.createPublishedConfession).not.toHaveBeenCalled();
  });

  it('applies the posting limit while Auto-post is off', async () => {
    prismaMock.createPendingConfession.mockRejectedValueOnce(
      Object.assign(new Error('Posting limit reached.'), { name: 'PostingLimitError', limit: 'burst', max: 3, minutes: 10 }),
    );

    const res = await post({ 'x-telegram-init-data': 'tg:2001' });

    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe('too_many_posts');
  });
});

describe('what the Mini App asks about posting', () => {
  it('tells the app whether Auto-post is on', async () => {
    const app = await server();
    const res = await app.inject({ method: 'GET', url: '/api/v1/confessions/settings' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ autoPublish: false, communityStats: { enabled: true, count: 43 } });
  });

  it('uses the admin public display override in the feed', async () => {
    prismaMock.$queryRaw.mockResolvedValue([{ config: { enabled: true, count: 120 } }]);
    const app = await server();
    const res = await app.inject({ method: 'GET', url: '/api/v1/confessions/settings' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ communityStats: { enabled: true, count: 120 } });
  });

  it("lists the statuses of the caller's own confessions only", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1' });
    prismaMock.confession.findMany.mockResolvedValue([{ id: 'c-1', status: 'published', confessionNumber: 12 }]);
    const app = await server();

    const res = await app.inject({ method: 'GET', url: '/api/v1/confessions/mine', headers: { 'x-telegram-init-data': 'tg:2001' } });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ items: [{ id: 'c-1', status: 'published', confessionNumber: 12, comments: 0 }] });
    expect(prismaMock.confession.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { authorId: 'user-1' }, take: 100 }));
  });

  it("counts the visible comments on each of the caller's confessions", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1' });
    prismaMock.confession.findMany.mockResolvedValue([
      { id: 'c-1', status: 'published', confessionNumber: 12 },
      { id: 'c-2', status: 'pending', confessionNumber: null },
    ]);
    prismaMock.$queryRaw.mockResolvedValue([{ confessionId: 'c-1', count: 8 }]);
    const app = await server();

    const res = await app.inject({ method: 'GET', url: '/api/v1/confessions/mine', headers: { 'x-telegram-init-data': 'tg:2001' } });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      items: [
        { id: 'c-1', status: 'published', confessionNumber: 12, comments: 8 },
        { id: 'c-2', status: 'pending', confessionNumber: null, comments: 0 },
      ],
    });
  });

  it('asks who is asking before listing anything', async () => {
    const app = await server();
    const res = await app.inject({ method: 'GET', url: '/api/v1/confessions/mine' });

    expect(res.statusCode).toBe(401);
    expect(prismaMock.confession.findMany).not.toHaveBeenCalled();
  });
});
