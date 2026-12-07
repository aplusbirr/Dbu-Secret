import Fastify, { type FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  admin: { findUnique: vi.fn() },
  confession: { findMany: vi.fn() },
}));
const mediaForStaffMock = vi.hoisted(() => vi.fn());

vi.mock('@dbu/database', () => ({ prisma: prismaMock, nextConfessionNumber: vi.fn() }));
vi.mock('../apps/api/src/media.js', () => ({ mediaForStaff: mediaForStaffMock }));
vi.mock('../apps/api/src/env.js', () => ({ env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: '' } }));
vi.mock('../apps/api/src/notify.js', () => ({
  broadcastToUsers: vi.fn(),
  notifyNewConfessionToUsers: vi.fn(),
  notifyPublished: vi.fn(),
  notifyRejected: vi.fn(),
  notifyRevision: vi.fn(),
}));

import { moderationRoutes } from '../apps/api/src/routes/moderation';
import { mediaForStaff } from '../apps/api/src/media';

let app: FastifyInstance;

beforeEach(async () => {
  prismaMock.admin.findUnique.mockReset();
  prismaMock.confession.findMany.mockReset();
  mediaForStaffMock.mockReset().mockResolvedValue(null);
  app = Fastify();
  await app.register(jwt, { secret: 'test-secret' });
  await app.register(moderationRoutes, { prefix: '/api/v1/moderation' });
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

describe('GET /moderation/history', () => {
  it('history counts only visible replies', async () => {
    prismaMock.admin.findUnique.mockResolvedValue({ id: 'admin-1', username: 'owner', role: 'moderator', isActive: true });
    prismaMock.confession.findMany.mockResolvedValue([
      { id: 'conf-1', status: 'published', content: 'x', _count: { comments: 3 } },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/moderation/history',
      headers: { authorization: `Bearer ${app.jwt.sign({ sub: 'admin-1' })}` },
    });

    expect(res.statusCode).toBe(200);
    expect(prismaMock.confession.findMany.mock.calls[0]?.[0].include).toEqual({
      category: true,
      // A reply under a removed comment is hidden from students, so it doesn't count either.
      _count: { select: { comments: { where: { status: 'published', OR: [{ parentId: null }, { parent: { status: 'published' } }] } } } },
    });
    expect(res.json()[0]._count).toEqual({ comments: 3 });
    expect(mediaForStaff).toHaveBeenCalledWith('conf-1');
  });

  it('includes photo and video metadata and signed URLs for history attachments', async () => {
    prismaMock.admin.findUnique.mockResolvedValue({ id: 'admin-1', username: 'owner', role: 'admin', isActive: true });
    prismaMock.confession.findMany.mockResolvedValue([
      { id: 'photo-confession', status: 'published', content: '', _count: { comments: 0 } },
      { id: 'video-confession', status: 'removed', content: 'Video confession', _count: { comments: 1 } },
    ]);
    mediaForStaffMock.mockImplementation(async (id: string) => id === 'photo-confession'
      ? { type: 'image', mime: 'image/jpeg', size: 1024, url: 'https://media.example/photo.jpg?signature=photo' }
      : { type: 'video', mime: 'video/mp4', size: 2048, url: 'https://media.example/video.mp4?signature=video' });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/moderation/history',
      headers: { authorization: `Bearer ${app.jwt.sign({ sub: 'admin-1' })}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      expect.objectContaining({
        id: 'photo-confession',
        media: { type: 'image', mime: 'image/jpeg', size: 1024, url: 'https://media.example/photo.jpg?signature=photo' },
      }),
      expect.objectContaining({
        id: 'video-confession',
        media: { type: 'video', mime: 'video/mp4', size: 2048, url: 'https://media.example/video.mp4?signature=video' },
      }),
    ]);
  });

  it('filters moderation history by search query and status', async () => {
    prismaMock.admin.findUnique.mockResolvedValue({ id: 'admin-1', username: 'owner', role: 'admin', isActive: true });
    prismaMock.confession.findMany.mockResolvedValue([]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/moderation/history?search=%2342&status=published',
      headers: { authorization: `Bearer ${app.jwt.sign({ sub: 'admin-1' })}` },
    });

    expect(res.statusCode).toBe(200);
    const args = prismaMock.confession.findMany.mock.calls[0]?.[0];
    expect(args.take).toBe(80);
    expect(args.where.status).toEqual({ in: ['published'] });
    expect(args.where.OR).toEqual(expect.arrayContaining([{ confessionNumber: 42 }]));
  });
});
