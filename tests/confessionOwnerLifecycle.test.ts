import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  category: { findUnique: vi.fn() },
  confession: { findUnique: vi.fn(), updateMany: vi.fn() },
}));
const mediaMock = vi.hoisted(() => ({
  mediaInfo: vi.fn(),
  removeMedia: vi.fn(),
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
  mediaInfo: mediaMock.mediaInfo,
  removeMedia: mediaMock.removeMedia,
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

const CONFESSION_ID = '11111111-1111-4111-8111-111111111111';
const HEADERS = { 'x-anonymous-id': 'stable-test-author' };
let app: FastifyInstance;

beforeEach(async () => {
  prismaMock.user.findUnique.mockReset();
  prismaMock.category.findUnique.mockReset();
  prismaMock.confession.findUnique.mockReset();
  prismaMock.confession.updateMany.mockReset();
  mediaMock.mediaInfo.mockReset();
  mediaMock.removeMedia.mockReset();
  prismaMock.user.findUnique.mockResolvedValue({ id: 'author-1' });
  mediaMock.mediaInfo.mockResolvedValue(null);
  mediaMock.removeMedia.mockResolvedValue(undefined);
  app = Fastify();
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
});

afterEach(async () => {
  await app.close();
});

describe('confession owner lifecycle', () => {
  it('only lets the author edit a pending confession', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: 'someone-else', status: 'pending' });

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/v1/confessions/${CONFESSION_ID}`,
      headers: HEADERS,
      payload: { content: 'A sufficiently long confession.', categorySlug: null },
    });

    expect(response.statusCode).toBe(404);
    expect(prismaMock.confession.updateMany).not.toHaveBeenCalled();
  });

  it('rejects edits after a confession leaves pending review', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: 'author-1', status: 'published' });

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/v1/confessions/${CONFESSION_ID}`,
      headers: HEADERS,
      payload: { content: 'A sufficiently long confession.', categorySlug: null },
    });

    expect(response.statusCode).toBe(409);
    // Live posts can't change under the reactions and replies they already have; deleting is the way out.
    expect(response.json().error.message).toContain('delete it');
    expect(prismaMock.confession.updateMany).not.toHaveBeenCalled();
  });

  it('updates content and category while the confession is pending', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: 'author-1', status: 'pending' });
    prismaMock.category.findUnique.mockResolvedValue({ id: 'category-1' });
    prismaMock.confession.updateMany.mockResolvedValue({ count: 1 });

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/v1/confessions/${CONFESSION_ID}`,
      headers: HEADERS,
      payload: { content: '  A sufficiently long confession.  ', categorySlug: 'crush' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: CONFESSION_ID,
      content: 'A sufficiently long confession.',
      categorySlug: 'crush',
    });
    expect(prismaMock.confession.updateMany).toHaveBeenCalledWith({
      where: { id: CONFESSION_ID, authorId: 'author-1', status: 'pending' },
      data: { content: 'A sufficiently long confession.', categoryId: 'category-1' },
    });
  });

  it('soft-removes a pending confession and cleans up its media', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: 'author-1', status: 'pending' });
    prismaMock.confession.updateMany.mockResolvedValue({ count: 1 });

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/v1/confessions/${CONFESSION_ID}`,
      headers: HEADERS,
    });

    expect(response.statusCode).toBe(204);
    expect(prismaMock.confession.updateMany).toHaveBeenCalledWith({
      where: { id: CONFESSION_ID, authorId: 'author-1', status: { in: ['pending', 'published'] } },
      data: { status: 'removed' },
    });
    expect(mediaMock.removeMedia).toHaveBeenCalledWith(CONFESSION_ID);
  });

  it('lets the author take down their own published confession', async () => {
    // Posts go live without review now, so deleting is the only way to take one back.
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: 'author-1', status: 'published' });
    prismaMock.confession.updateMany.mockResolvedValue({ count: 1 });

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/v1/confessions/${CONFESSION_ID}`,
      headers: HEADERS,
    });

    expect(response.statusCode).toBe(204);
    expect(prismaMock.confession.updateMany).toHaveBeenCalledWith({
      where: { id: CONFESSION_ID, authorId: 'author-1', status: { in: ['pending', 'published'] } },
      data: { status: 'removed' },
    });
    expect(mediaMock.removeMedia).toHaveBeenCalledWith(CONFESSION_ID);
  });

  it("never takes down someone else's published confession", async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: 'someone-else', status: 'published' });

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/v1/confessions/${CONFESSION_ID}`,
      headers: HEADERS,
    });

    expect(response.statusCode).toBe(404);
    expect(prismaMock.confession.updateMany).not.toHaveBeenCalled();
    expect(mediaMock.removeMedia).not.toHaveBeenCalled();
  });

  it('keeps a rejected confession out of the author-delete path', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: 'author-1', status: 'rejected' });

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/v1/confessions/${CONFESSION_ID}`,
      headers: HEADERS,
    });

    expect(response.statusCode).toBe(409);
    expect(prismaMock.confession.updateMany).not.toHaveBeenCalled();
  });
});
