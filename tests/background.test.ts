import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
  confession: { findUnique: vi.fn(), create: vi.fn() },
  comment: { create: vi.fn(), count: vi.fn() },
  category: { findUnique: vi.fn() },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  createPublishedConfession: vi.fn(),
}));
const notifyMock = vi.hoisted(() => ({
  notifyAdminsNewSubmission: vi.fn(),
  notifyAdminsNewReport: vi.fn(async () => undefined),
  notifyComment: vi.fn(async () => undefined),
  notifyCommentPosted: vi.fn(async () => true),
  notifyReceived: vi.fn(),
  notifyNewConfessionToUsers: vi.fn(),
  notifyPublished: vi.fn(),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: prismaMock.createPublishedConfession,
  createPendingConfession: vi.fn(),
  // These tests cover a Telegram post going live, which happens while Auto-post is on.
  readAutoPublish: async () => true,
  Prisma: { join: (values: unknown[]) => values },
}));
vi.mock('../apps/api/src/env.js', () => ({
  env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_IDS: [], ADMIN_URL: 'https://example.test/admin' },
}));
vi.mock('../apps/api/src/notify.js', () => notifyMock);
const commentNoticesMock = vi.hoisted(() => ({ notifyCommentActivity: vi.fn(async () => undefined) }));
vi.mock('../apps/api/src/commentNotices.js', () => commentNoticesMock);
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
    vi.clearAllMocks();
    notifyMock.notifyAdminsNewSubmission.mockResolvedValue(undefined);
    notifyMock.notifyCommentPosted.mockResolvedValue(true);
    notifyMock.notifyPublished.mockResolvedValue(true);
    notifyMock.notifyNewConfessionToUsers.mockResolvedValue(undefined);
    prismaMock.$queryRaw.mockResolvedValue([]);
    prismaMock.comment.count.mockResolvedValue(0);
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

  async function post(headers: Record<string, string>) {
    const server = Fastify();
    await server.register(confessionRoutes, { prefix: '/api/v1/confessions' });
    return server.inject({
      method: 'POST',
      url: '/api/v1/confessions',
      headers,
      payload: { content: 'A confession long enough to pass validation.', language: 'en' },
    });
  }

  function postingLimit(limit: 'burst' | 'daily', max: number, minutes: number) {
    return Object.assign(new Error('Posting limit reached.'), { name: 'PostingLimitError', limit, max, minutes });
  }

  it('publishes immediately and hands the author, subscriber and admin messages to Vercel', async () => {
    const waitUntil = simulateVercel();
    const telegram = deferred();
    notifyMock.notifyPublished.mockReturnValue(telegram.promise);
    notifyMock.notifyNewConfessionToUsers.mockReturnValue(telegram.promise);
    notifyMock.notifyAdminsNewSubmission.mockReturnValue(telegram.promise);

    const res = await post({ 'x-telegram-init-data': 'tg:2001' });

    // The reply went out while Telegram had not answered yet.
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'published', confessionNumber: 42 });
    expect(res.json()).not.toHaveProperty('authorId');
    expect(notifyMock.notifyPublished).toHaveBeenCalledTimes(1);
    expect(notifyMock.notifyNewConfessionToUsers).toHaveBeenCalledTimes(1);
    // Nobody reviews a post before it goes live any more, so admins see each one as it is published.
    expect(notifyMock.notifyAdminsNewSubmission).toHaveBeenCalledWith({ confessionId: expect.any(String), source: 'miniapp' });
    expect(waitUntil).toHaveBeenCalledTimes(3);

    telegram.resolve();
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
  });

  it("sends a browser visitor's confession to the review queue, and tells only the admins", async () => {
    // A browser identity is a made-up device id that costs nothing to change, so it can't publish
    // on its own or reach every student's Telegram.
    prismaMock.confession.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      ...data,
      createdAt: new Date('2026-12-05T10:00:00Z'),
    }));

    const res = await post({ 'x-anonymous-id': 'browser-device-1' });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'pending', confessionNumber: null });
    expect(prismaMock.createPublishedConfession).not.toHaveBeenCalled();
    expect(prismaMock.confession.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'pending', content: 'A confession long enough to pass validation.' }),
    }));
    expect(notifyMock.notifyNewConfessionToUsers).not.toHaveBeenCalled();
    expect(notifyMock.notifyPublished).not.toHaveBeenCalled();
    expect(notifyMock.notifyAdminsNewSubmission).toHaveBeenCalledWith({ confessionId: expect.any(String), source: 'web' });
  });

  it('notifies the commenter in Telegram and hands the comment to the comment notices after a Mini App reply', async () => {
    const waitUntil = simulateVercel();
    prismaMock.confession.findUnique.mockResolvedValue({
      status: 'published',
      confessionNumber: 24,
      author: { id: 'confessor-1', telegramId: 3002n, language: 'am' },
    });
    prismaMock.comment.create.mockResolvedValue({
      id: 'comment-1',
      content: 'A helpful reply.',
      createdAt: new Date('2026-12-05T10:00:00Z'),
    });
    const server = Fastify();
    await server.register(confessionRoutes, { prefix: '/api/v1/confessions' });

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions/confession-1/comments',
      headers: { 'x-telegram-init-data': 'tg:2001' },
      payload: { content: 'A helpful reply.' },
    });

    expect(response.statusCode).toBe(201);
    expect(notifyMock.notifyCommentPosted).toHaveBeenCalledWith({
      telegramId: 2001n,
      language: 'en',
      number: 24,
    });
    // The comment notices decide who else hears about it (the confessor, or the writer of the comment answered).
    expect(commentNoticesMock.notifyCommentActivity).toHaveBeenCalledWith('comment-1');
    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
    expect(waitUntil).toHaveBeenCalledTimes(2);
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
    await server.close();
  });

  it('explains a burst of posts with a 429 the app can show', async () => {
    prismaMock.createPublishedConfession.mockRejectedValueOnce(postingLimit('burst', 3, 10));

    const res = await post({ 'x-telegram-init-data': 'tg:2001' });

    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatchObject({ code: 'too_many_posts', max: 3, minutes: 10 });
    expect(res.json().error.message).toContain('3 confessions in the last 10 minutes');
    expect(notifyMock.notifyNewConfessionToUsers).not.toHaveBeenCalled();
    expect(notifyMock.notifyAdminsNewSubmission).not.toHaveBeenCalled();
  });

  it('explains the daily limit with its own code', async () => {
    prismaMock.createPublishedConfession.mockRejectedValueOnce(postingLimit('daily', 10, 24 * 60));

    const res = await post({ 'x-telegram-init-data': 'tg:2001' });

    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatchObject({ code: 'daily_post_limit', max: 10, minutes: 24 * 60 });
    expect(res.json().error.message).toContain('10 confessions in the last 24 hours');
  });
});
