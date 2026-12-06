import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  confession: { findMany: vi.fn(), count: vi.fn() },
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
  prismaMock.confession.findMany.mockReset().mockResolvedValue([]);
  prismaMock.confession.count.mockReset().mockResolvedValue(0);
  app = Fastify();
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
});

afterEach(async () => {
  await app.close();
});

describe('confession feed search', () => {
  it('searches by exact confession number, including a hash prefix and leading zeroes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/confessions?search=%230024',
    });

    expect(response.statusCode).toBe(200);
    expect(prismaMock.confession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'published', confessionNumber: 24 },
    }));
  });

  it('matches each keyword against content or either category language', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/confessions?search=quiet%20cedar',
    });

    expect(response.statusCode).toBe(200);
    expect(prismaMock.confession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        status: 'published',
        AND: ['quiet', 'cedar'].map((term) => ({
          OR: [
            { content: { contains: term, mode: 'insensitive' } },
            { category: { is: { nameEn: { contains: term, mode: 'insensitive' } } } },
            { category: { is: { nameAm: { contains: term, mode: 'insensitive' } } } },
          ],
        })),
      },
    }));
  });
});
