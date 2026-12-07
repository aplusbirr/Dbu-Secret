import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), upsert: vi.fn() },
  confession: { findUnique: vi.fn() },
  comment: { findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
  report: { create: vi.fn(), count: vi.fn(async () => 0) },
}));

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
vi.mock('../apps/api/src/staffAuth.js', () => ({ activeAdmin: vi.fn(async () => null) }));
vi.mock('../apps/api/src/userAliases.js', () => ({ ensureUsername: vi.fn(async () => 'Anonymous Cedar') }));

import { confessionRoutes } from '../apps/api/src/routes/confessions';

let app: FastifyInstance;

beforeEach(async () => {
  prismaMock.confession.findUnique.mockReset();
  prismaMock.comment.findMany.mockReset();
  prismaMock.comment.updateMany.mockReset();
  prismaMock.comment.findUnique.mockReset();
  prismaMock.user.findUnique.mockReset();
  prismaMock.user.upsert.mockReset();
  prismaMock.report.create.mockReset();
  app = Fastify();
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
});

afterEach(async () => {
  await app.close();
});

describe('public confession comments', () => {
  it('does not expose comments for a confession that is not published', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'pending' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/confessions/11111111-1111-4111-8111-111111111111/comments',
    });

    expect(response.statusCode).toBe(404);
    expect(prismaMock.comment.findMany).not.toHaveBeenCalled();
  });

  it('returns anonymous comments for a published confession', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'published' });
    prismaMock.comment.findMany.mockResolvedValue([
      {
        id: 'comment-1',
        content: 'A public reply',
        createdAt: new Date('2026-12-05T10:00:00Z'),
        author: null,
      },
    ]);

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/confessions/11111111-1111-4111-8111-111111111111/comments',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [
        {
          id: 'comment-1',
          content: 'A public reply',
          createdAt: '2026-12-05T10:00:00.000Z',
          authorAlias: null,
          mine: false,
          asConfessor: false,
          parentId: null,
          replyToId: null,
          media: null,
          likes: 0,
          dislikes: 0,
          liked: false,
          disliked: false,
        },
      ],
      viewerIsAuthor: false,
      nextCursor: null,
      pollFrom: expect.any(String),
    });
  });

  it('marks a comment as mine only for its authenticated author', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'published' });
    prismaMock.user.findUnique.mockResolvedValue({ id: 'viewer-1' });
    prismaMock.comment.findMany.mockResolvedValue([
      {
        id: 'comment-owned',
        content: 'My reply',
        createdAt: new Date('2026-12-05T10:00:00Z'),
        author: { id: 'viewer-1', alias: 'Quiet Cedar' },
      },
    ]);

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/confessions/11111111-1111-4111-8111-111111111111/comments',
      headers: { 'x-anonymous-id': 'stable-author' },
    });

    expect(response.json().items[0]).toMatchObject({ id: 'comment-owned', mine: true });
  });

  it('updates only the current author’s published comment', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'author-1' });
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'published' });
    prismaMock.comment.updateMany.mockResolvedValue({ count: 1 });

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/v1/confessions/11111111-1111-4111-8111-111111111111/comments/comment-1',
      headers: { 'x-anonymous-id': 'stable-author' },
      payload: { content: 'Updated comment text' },
    });

    expect(response.statusCode).toBe(200);
    expect(prismaMock.comment.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'comment-1',
        confessionId: '11111111-1111-4111-8111-111111111111',
        authorId: 'author-1',
        status: 'published',
      },
      data: { content: 'Updated comment text' },
    });
  });

  it('does not delete another author’s comment', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'author-1' });
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'published' });
    prismaMock.comment.updateMany.mockResolvedValue({ count: 0 });

    const response = await app.inject({
      method: 'DELETE',
      url: '/api/v1/confessions/11111111-1111-4111-8111-111111111111/comments/comment-1',
      headers: { 'x-anonymous-id': 'stable-author' },
    });

    expect(response.statusCode).toBe(404);
  });

  it('creates a moderation report tied to the confession and comment', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'published', confessionNumber: 24 });
    prismaMock.comment.findUnique.mockResolvedValue({
      id: 'comment-1',
      confessionId: '11111111-1111-4111-8111-111111111111',
      content: 'A reported comment',
      status: 'published',
    });
    prismaMock.user.upsert.mockResolvedValue({ id: 'reporter-1' });
    prismaMock.report.create.mockResolvedValue({ id: 'report-1', status: 'open', createdAt: new Date() });

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/confessions/11111111-1111-4111-8111-111111111111/comments/comment-1/report',
      headers: { 'x-anonymous-id': 'stable-reporter' },
      payload: { reason: 'harassment', note: 'This violates the comment rules.' },
    });

    expect(response.statusCode).toBe(201);
    expect(prismaMock.report.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        confessionId: '11111111-1111-4111-8111-111111111111',
        reporterId: 'reporter-1',
        reason: 'harassment',
        details: 'Comment ID: comment-1\nComment: A reported comment\nReporter note: This violates the comment rules.',
      }),
    }));
  });
});
