import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  confession: { findMany: vi.fn(), count: vi.fn() },
  category: { findMany: vi.fn() },
  // Reaction and comment totals for the listed confessions.
  $queryRaw: vi.fn(async () => []),
}));
const activeAdminMock = vi.hoisted(() => vi.fn<(req: unknown) => Promise<{ id: string } | null>>(async () => null));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: vi.fn(),
  Prisma: { join: (values: unknown[]) => values },
}));
vi.mock('../apps/api/src/env.js', () => ({ env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: '' } }));
vi.mock('../apps/api/src/media.js', () => ({
  MediaError: class MediaError extends Error {},
  claimUpload: vi.fn(),
  createUploadSlot: vi.fn(),
  decodeMedia: vi.fn(),
  mediaInfo: vi.fn(),
  removeMedia: vi.fn(),
  saveMedia: vi.fn(),
  sendMedia: vi.fn(),
  uploadRequestProblem: vi.fn(),
  verifyUploadToken: vi.fn(),
}));
vi.mock('../apps/api/src/notify.js', () => ({
  notifyAdminsNewReport: vi.fn(),
  notifyAdminsNewSubmission: vi.fn(),
  notifyComment: vi.fn(),
  notifyReceived: vi.fn(),
}));
vi.mock('../apps/api/src/background.js', () => ({ inBackground: vi.fn() }));
vi.mock('../apps/api/src/staffAuth.js', () => ({ activeAdmin: activeAdminMock }));
vi.mock('../apps/api/src/userAliases.js', () => ({ ensureUsername: vi.fn(async () => 'Anonymous Cedar') }));

import { confessionRoutes } from '../apps/api/src/routes/confessions';

let app: FastifyInstance;

beforeEach(async () => {
  prismaMock.confession.findMany.mockReset().mockResolvedValue([]);
  prismaMock.confession.count.mockReset().mockResolvedValue(0);
  prismaMock.category.findMany.mockReset().mockResolvedValue([]);
  app = Fastify();
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
});

afterEach(async () => {
  await app.close();
});

// Each test asks for its own category: the public feed keeps answers for a few seconds per query.
describe('browsing order', () => {
  it('lists the newest confessions first by default', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/confessions?category=school' });

    expect(response.statusCode).toBe(200);
    expect(prismaMock.confession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: { createdAt: 'desc' },
    }));
  });

  it('lists the most-reacted confessions first when asked for popular ones, newest first among equals', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/confessions?category=funny&sort=top' });

    expect(response.statusCode).toBe(200);
    expect(prismaMock.confession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ reactions: { _count: 'desc' } }, { createdAt: 'desc' }],
    }));
  });

  it('never answers a popular request with the newest list it just served', async () => {
    await app.inject({ method: 'GET', url: '/api/v1/confessions?category=crush' });
    await app.inject({ method: 'GET', url: '/api/v1/confessions?category=crush&sort=top' });

    expect(prismaMock.confession.findMany).toHaveBeenCalledTimes(2);
    expect(prismaMock.confession.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      orderBy: [{ reactions: { _count: 'desc' } }, { createdAt: 'desc' }],
    }));
  });
});

describe('topic counts', () => {
  it('counts the published confessions in every topic, plus the total', async () => {
    prismaMock.category.findMany.mockResolvedValue([
      { slug: 'crush', _count: { confessions: 3 } },
      { slug: 'faith', _count: { confessions: 0 } },
    ]);
    prismaMock.confession.count.mockResolvedValue(7);

    const response = await app.inject({ method: 'GET', url: '/api/v1/confessions/topics' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      total: 7,
      topics: [
        { slug: 'crush', count: 3 },
        { slug: 'faith', count: 0 },
      ],
    });
    expect(prismaMock.confession.count).toHaveBeenCalledWith({ where: { status: 'published' } });
    expect(prismaMock.category.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: { slug: true, _count: { select: { confessions: { where: { status: 'published' } } } } },
    }));
  });

  it('lets the edge keep the counts briefly, since every student sees the same numbers', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/confessions/topics' });

    expect(response.headers['cache-control']).toMatch(/^public, s-maxage=\d+/);
  });
});

describe('confessions without a topic', () => {
  it('are listed under Other, where the app already shows them', async () => {
    await app.inject({ method: 'GET', url: '/api/v1/confessions?category=other' });

    expect(prismaMock.confession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'published', OR: [{ category: { slug: 'other' } }, { categoryId: null }] },
    }));
  });

  it('count towards Other', async () => {
    vi.resetModules();
    const { confessionRoutes: freshRoutes } = await import('../apps/api/src/routes/confessions');
    const fresh = Fastify();
    await fresh.register(freshRoutes, { prefix: '/api/v1/confessions' });
    prismaMock.category.findMany.mockResolvedValue([
      { slug: 'crush', _count: { confessions: 2 } },
      { slug: 'other', _count: { confessions: 1 } },
    ]);
    prismaMock.confession.count.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      ('categoryId' in where && where.categoryId === null ? 9 : 12));

    const response = await fresh.inject({ method: 'GET', url: '/api/v1/confessions/topics' });
    await fresh.close();

    expect(response.json()).toEqual({
      total: 12,
      topics: [
        { slug: 'crush', count: 2 },
        { slug: 'other', count: 10 },
      ],
    });
    expect(prismaMock.confession.count).toHaveBeenCalledWith({ where: { status: 'published', categoryId: null } });
  });
});

describe('what the feed shows of each confession', () => {
  const row = {
    id: 'conf-private-1',
    confessionNumber: 31,
    content: 'A confession for the privacy check.',
    status: 'published',
    authorId: 'private-author-id',
    moderatorNote: 'Approved after a second look.',
    rejectionReason: null,
    createdAt: new Date('2026-12-06T10:00:00Z'),
    author: { id: 'private-author-id', alias: 'Amber Falcon', gender: 'female' },
  };

  it("never gives a visitor the author's account id or the moderators' notes", async () => {
    prismaMock.confession.findMany.mockResolvedValue([row]);
    prismaMock.confession.count.mockResolvedValue(1);

    const response = await app.inject({ method: 'GET', url: '/api/v1/confessions?category=privacy-visitor' });

    expect(response.statusCode).toBe(200);
    const [item] = response.json().items;
    expect(item).toMatchObject({
      id: 'conf-private-1',
      confessionNumber: 31,
      authorAlias: 'Amber Falcon',
      authorGender: 'female',
    });
    expect(item).not.toHaveProperty('authorId');
    expect(item).not.toHaveProperty('moderatorNote');
    expect(item).not.toHaveProperty('rejectionReason');
    expect(item).not.toHaveProperty('author');
  });

  it('still gives staff the moderation notes the console shows', async () => {
    activeAdminMock.mockResolvedValueOnce({ id: 'admin-1' });
    prismaMock.confession.findMany.mockResolvedValue([row]);
    prismaMock.confession.count.mockResolvedValue(1);

    const response = await app.inject({ method: 'GET', url: '/api/v1/confessions?category=privacy-staff' });

    expect(response.statusCode).toBe(200);
    expect(response.json().items[0]).toMatchObject({ moderatorNote: 'Approved after a second look.', rejectionReason: null });
  });
});
