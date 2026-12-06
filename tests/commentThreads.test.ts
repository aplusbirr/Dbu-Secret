import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), upsert: vi.fn() },
  confession: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  comment: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  $queryRaw: vi.fn(),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: vi.fn(),
  createPendingConfession: vi.fn(),
  readAutoPublish: async () => false,
  Prisma: { join: (values: unknown[]) => values },
}));
vi.mock('../apps/api/src/env.js', () => ({ env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: '' } }));
vi.mock('../apps/api/src/media.js', () => ({
  MediaError: class MediaError extends Error {},
  claimUpload: vi.fn(),
  createUploadSlot: vi.fn(),
  decodeMedia: vi.fn(),
  mediaInfo: vi.fn(async () => null),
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
  notifyCommentPosted: vi.fn(async () => true),
  notifyNewConfessionToUsers: vi.fn(),
  notifyPublished: vi.fn(),
  notifyReceived: vi.fn(),
}));
vi.mock('../apps/api/src/background.js', () => ({ inBackground: vi.fn() }));
vi.mock('../apps/api/src/staffAuth.js', () => ({ activeAdmin: vi.fn(async () => null) }));
vi.mock('../apps/api/src/userAliases.js', () => ({ ensureUsername: vi.fn(async () => 'Bold River') }));
vi.mock('../apps/api/src/commentNotices.js', () => ({ notifyCommentActivity: vi.fn(async () => undefined) }));

import { confessionRoutes } from '../apps/api/src/routes/confessions';

const CONFESSION = '11111111-1111-4111-8111-111111111111';
const TARGET = '22222222-2222-4222-8222-222222222222';

let app: FastifyInstance;

beforeEach(async () => {
  vi.clearAllMocks();
  prismaMock.user.findUnique.mockResolvedValue(null);
  prismaMock.user.upsert.mockResolvedValue({ id: 'user-2', isBanned: false });
  prismaMock.confession.findUnique.mockResolvedValue({ status: 'published', confessionNumber: 24, authorId: 'confessor-1' });
  prismaMock.comment.findMany.mockResolvedValue([]);
  prismaMock.comment.findFirst.mockResolvedValue(null);
  prismaMock.comment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'new-comment',
    content: data.content,
    createdAt: new Date('2026-12-06T10:00:00Z'),
  }));
  prismaMock.$queryRaw.mockResolvedValue([]);
  app = Fastify();
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
});

afterEach(async () => {
  await app.close();
});

function postComment(payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/confessions/${CONFESSION}/comments`,
    headers: { 'x-anonymous-id': 'stable-commenter' },
    payload,
  });
}

describe('threaded comments', () => {
  it('lists replies with their thread, likes and Author flag', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'viewer-1' });
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'published', authorId: 'viewer-1' });
    prismaMock.comment.findMany.mockResolvedValue([
      {
        id: 'c-1',
        content: 'Thank you all.',
        createdAt: new Date('2026-12-06T08:00:00Z'),
        asConfessor: true,
        parentId: null,
        replyToId: null,
        author: { id: 'viewer-1', alias: 'Quiet Cedar' },
        _count: { likes: 0 },
        likes: [],
      },
      {
        id: 'c-2',
        content: 'Same thing happened to me.',
        createdAt: new Date('2026-12-06T09:00:00Z'),
        asConfessor: false,
        parentId: 'c-1',
        replyToId: 'c-1',
        author: { id: 'user-2', alias: 'Bold River' },
        _count: { likes: 3 },
        likes: [{ userId: 'viewer-1' }],
      },
    ]);

    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/confessions/${CONFESSION}/comments`,
      headers: { 'x-anonymous-id': 'stable-viewer' },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.viewerIsAuthor).toBe(true);
    expect(body.items[0]).toMatchObject({ id: 'c-1', asConfessor: true, authorAlias: null, mine: true, likes: 0, liked: false });
    expect(body.items[1]).toMatchObject({
      id: 'c-2',
      asConfessor: false,
      authorAlias: 'Bold River',
      parentId: 'c-1',
      replyToId: 'c-1',
      likes: 3,
      liked: true,
      mine: false,
    });
    // An Author comment never carries the confessor's username.
    expect(JSON.stringify(body)).not.toContain('Quiet Cedar');
    // The viewer's own like is looked up in the same query.
    expect(prismaMock.comment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        likes: { where: { userId: 'viewer-1' }, select: { userId: true } },
        _count: { select: { likes: true } },
      }),
    }));
  });

  it('tells a visitor who did not write the confession that they are not its author', async () => {
    const response = await app.inject({ method: 'GET', url: `/api/v1/confessions/${CONFESSION}/comments` });

    expect(response.json()).toEqual({ items: [], viewerIsAuthor: false });
  });

  it('hides replies whose comment was removed', async () => {
    await app.inject({ method: 'GET', url: `/api/v1/confessions/${CONFESSION}/comments` });

    expect(prismaMock.comment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        confessionId: CONFESSION,
        status: 'published',
        OR: [{ parentId: null }, { parent: { status: 'published' } }],
      },
    }));
  });

  it('threads a reply to a reply under the top comment', async () => {
    prismaMock.comment.findFirst.mockResolvedValue({ id: TARGET, parentId: 'c-1' });

    const response = await postComment({ content: 'Answering your reply.', replyToId: TARGET });

    expect(response.statusCode).toBe(201);
    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ parentId: 'c-1', replyToId: TARGET, asConfessor: false }),
    }));
    expect(response.json()).toMatchObject({ parentId: 'c-1', replyToId: TARGET, mine: true, likes: 0, liked: false });
  });

  it('threads a reply to a top comment under itself', async () => {
    prismaMock.comment.findFirst.mockResolvedValue({ id: TARGET, parentId: null });

    const response = await postComment({ content: 'Answering your comment.', replyToId: TARGET });

    expect(response.statusCode).toBe(201);
    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ parentId: TARGET, replyToId: TARGET }),
    }));
  });

  it('refuses a reply to a comment on another confession', async () => {
    const response = await postComment({ content: 'Answering elsewhere.', replyToId: TARGET });

    expect(prismaMock.comment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: TARGET,
        confessionId: CONFESSION,
        status: 'published',
        OR: [{ parentId: null }, { parent: { status: 'published' } }],
      },
    }));
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('not_found');
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
  });

  it('lets only the confessor post as Author', async () => {
    const refused = await postComment({ content: 'Pretending to be the author.', asConfessor: true });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.code).toBe('forbidden');
    expect(prismaMock.comment.create).not.toHaveBeenCalled();

    prismaMock.user.upsert.mockResolvedValue({ id: 'confessor-1', isBanned: false });
    const accepted = await postComment({ content: 'Thank you all.', asConfessor: true });
    expect(accepted.statusCode).toBe(201);
    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ asConfessor: true, authorId: 'confessor-1', parentId: null, replyToId: null }),
    }));
    expect(accepted.json()).toMatchObject({ asConfessor: true, authorAlias: null, mine: true });
  });

  it('rejects a reply id that is not an id', async () => {
    const response = await postComment({ content: 'Hello.', replyToId: 'abc' });

    expect(response.statusCode).toBe(400);
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
  });

  it('counts only visible comments on the feed', async () => {
    prismaMock.confession.findMany.mockResolvedValue([{ id: 'conf-1', author: null }]);
    prismaMock.confession.count.mockResolvedValue(1);

    const response = await app.inject({ method: 'GET', url: '/api/v1/confessions?pageSize=7' });

    expect(response.statusCode).toBe(200);
    const sql = prismaMock.$queryRaw.mock.calls
      .map(([strings]) => (strings as string[]).join('?'))
      .find((text) => text.includes('FROM comments'));
    expect(sql).toBeDefined();
    expect(sql).toContain('parent_id IS NULL');
    expect(sql).toContain("p.status = 'published'");
  });
});
