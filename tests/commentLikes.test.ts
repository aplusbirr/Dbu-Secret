import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), upsert: vi.fn() },
  confession: { findUnique: vi.fn() },
  comment: { findFirst: vi.fn() },
  commentLike: { upsert: vi.fn(), deleteMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
  commentDislike: { upsert: vi.fn(), deleteMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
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
  notifyCommentPosted: vi.fn(),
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
const COMMENT = '22222222-2222-4222-8222-222222222222';
const LIKE_URL = `/api/v1/confessions/${CONFESSION}/comments/${COMMENT}/like`;
const DISLIKE_URL = `/api/v1/confessions/${CONFESSION}/comments/${COMMENT}/dislike`;
const VISITOR = { 'x-anonymous-id': 'stable-liker' };

let app: FastifyInstance;

beforeEach(async () => {
  vi.clearAllMocks();
  prismaMock.confession.findUnique.mockResolvedValue({ status: 'published' });
  prismaMock.user.upsert.mockResolvedValue({ id: 'user-2', isBanned: false });
  prismaMock.user.findUnique.mockResolvedValue({ id: 'user-2' });
  prismaMock.comment.findFirst.mockResolvedValue({ id: COMMENT });
  prismaMock.commentLike.upsert.mockResolvedValue({});
  prismaMock.commentLike.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.commentLike.count.mockResolvedValue(4);
  prismaMock.commentLike.findFirst.mockResolvedValue(null);
  prismaMock.commentDislike.upsert.mockResolvedValue({});
  prismaMock.commentDislike.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.commentDislike.count.mockResolvedValue(0);
  prismaMock.commentDislike.findFirst.mockResolvedValue(null);
  app = Fastify();
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
});

afterEach(async () => {
  await app.close();
});

describe('comment likes', () => {
  it('likes a visible comment once and clears any prior dislike', async () => {
    const response = await app.inject({ method: 'PUT', url: LIKE_URL, headers: VISITOR });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ likes: 4, dislikes: 0, liked: true, disliked: false });
    expect(prismaMock.commentDislike.deleteMany).toHaveBeenCalledWith({ where: { commentId: COMMENT, userId: 'user-2' } });
    expect(prismaMock.comment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: COMMENT,
        confessionId: CONFESSION,
        status: 'published',
        OR: [{ parentId: null }, { parent: { status: 'published' } }],
      },
    }));
    expect(prismaMock.commentLike.upsert).toHaveBeenCalledWith({
      where: { commentId_userId: { commentId: COMMENT, userId: 'user-2' } },
      create: { commentId: COMMENT, userId: 'user-2' },
      update: {},
    });
    expect(prismaMock.commentLike.count).toHaveBeenCalledWith({ where: { commentId: COMMENT } });
  });

  it('counts a second like from the same person once', async () => {
    const first = await app.inject({ method: 'PUT', url: LIKE_URL, headers: VISITOR });
    const second = await app.inject({ method: 'PUT', url: LIKE_URL, headers: VISITOR });

    expect(prismaMock.commentLike.upsert).toHaveBeenCalledTimes(2);
    expect(second.json()).toEqual(first.json());
  });

  it('unlikes', async () => {
    prismaMock.commentLike.count.mockResolvedValue(3);

    const response = await app.inject({ method: 'DELETE', url: LIKE_URL, headers: VISITOR });

    expect(response.statusCode).toBe(200);
    expect(prismaMock.commentLike.deleteMany).toHaveBeenCalledWith({ where: { commentId: COMMENT, userId: 'user-2' } });
    expect(response.json()).toEqual({ likes: 3, dislikes: 0, liked: false, disliked: false });
  });

  it('unlikes for someone who never liked anything', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    const response = await app.inject({ method: 'DELETE', url: LIKE_URL, headers: VISITOR });

    expect(response.json()).toEqual({ likes: 4, dislikes: 0, liked: false, disliked: false });
    expect(prismaMock.commentLike.deleteMany).not.toHaveBeenCalled();
  });

  it('dislikes a visible comment and clears any prior like', async () => {
    prismaMock.commentLike.count.mockResolvedValue(2);
    prismaMock.commentDislike.count.mockResolvedValue(1);

    const response = await app.inject({ method: 'PUT', url: DISLIKE_URL, headers: VISITOR });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ likes: 2, dislikes: 1, liked: false, disliked: true });
    expect(prismaMock.commentLike.deleteMany).toHaveBeenCalledWith({ where: { commentId: COMMENT, userId: 'user-2' } });
    expect(prismaMock.commentDislike.upsert).toHaveBeenCalledWith({
      where: { commentId_userId: { commentId: COMMENT, userId: 'user-2' } },
      create: { commentId: COMMENT, userId: 'user-2' },
      update: {},
    });
  });

  it('undislikes a comment', async () => {
    prismaMock.commentLike.count.mockResolvedValue(4);
    prismaMock.commentDislike.count.mockResolvedValue(0);

    const response = await app.inject({ method: 'DELETE', url: DISLIKE_URL, headers: VISITOR });

    expect(response.statusCode).toBe(200);
    expect(prismaMock.commentDislike.deleteMany).toHaveBeenCalledWith({ where: { commentId: COMMENT, userId: 'user-2' } });
    expect(response.json()).toEqual({ likes: 4, dislikes: 0, liked: false, disliked: false });
  });

  it('asks who is liking', async () => {
    const liking = await app.inject({ method: 'PUT', url: LIKE_URL });
    const unliking = await app.inject({ method: 'DELETE', url: LIKE_URL });

    expect(liking.statusCode).toBe(401);
    expect(unliking.statusCode).toBe(401);
    expect(prismaMock.commentLike.upsert).not.toHaveBeenCalled();
  });

  it('refuses a banned account', async () => {
    prismaMock.user.upsert.mockResolvedValue({ id: 'user-2', isBanned: true });

    const response = await app.inject({ method: 'PUT', url: LIKE_URL, headers: VISITOR });

    expect(response.statusCode).toBe(403);
    expect(prismaMock.commentLike.upsert).not.toHaveBeenCalled();
  });

  it('refuses a hidden comment', async () => {
    prismaMock.comment.findFirst.mockResolvedValue(null);

    const response = await app.inject({ method: 'PUT', url: LIKE_URL, headers: VISITOR });

    expect(response.statusCode).toBe(404);
    expect(prismaMock.commentLike.upsert).not.toHaveBeenCalled();
  });

  it('refuses a comment on a confession that is not published', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'pending' });

    const response = await app.inject({ method: 'PUT', url: LIKE_URL, headers: VISITOR });

    expect(response.statusCode).toBe(404);
    expect(prismaMock.commentLike.upsert).not.toHaveBeenCalled();
  });
});
