import Fastify, { type FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  admin: { findUnique: vi.fn() },
  confession: { findMany: vi.fn() },
}));

vi.mock('@dbu/database', () => ({ prisma: prismaMock, nextConfessionNumber: vi.fn() }));
vi.mock('../apps/api/src/env.js', () => ({ env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: '' } }));
vi.mock('../apps/api/src/notify.js', () => ({
  broadcastToUsers: vi.fn(),
  notifyNewConfessionToUsers: vi.fn(),
  notifyPublished: vi.fn(),
  notifyRejected: vi.fn(),
  notifyRevision: vi.fn(),
}));

import { moderationRoutes } from '../apps/api/src/routes/moderation';

let app: FastifyInstance;

beforeEach(async () => {
  prismaMock.admin.findUnique.mockReset();
  prismaMock.confession.findMany.mockReset();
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
      _count: { select: { comments: { where: { status: 'published' } } } },
    });
    expect(res.json()[0]._count).toEqual({ comments: 3 });
  });
});
