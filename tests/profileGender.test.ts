import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPendingConfession: vi.fn(),
  createPublishedConfession: vi.fn(),
  readAutoPublish: vi.fn(async () => false),
  PUBLISHING_SETTING_ID: 'publishing',
  Prisma: { join: (values: unknown[]) => values },
}));

vi.mock('../apps/api/src/env.js', () => ({
  env: {
    JWT_SECRET: 'test-jwt-secret-long-enough',
    TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN',
  },
}));

import { profileRoutes } from '../apps/api/src/routes/profile';

describe('profile gender routes', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    prismaMock.user.findUnique.mockReset();
    prismaMock.user.upsert.mockReset().mockResolvedValue({ id: 'user-1' });
    app = Fastify();
    await app.register(profileRoutes, { prefix: '/api/v1/profile' });
  });

  afterEach(async () => {
    await app.close();
  });

  it('requires an identity to read or update gender', async () => {
    const getRes = await app.inject({ method: 'GET', url: '/api/v1/profile/gender' });
    expect(getRes.statusCode).toBe(401);

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/profile/gender',
      payload: { gender: 'male' },
    });
    expect(putRes.statusCode).toBe(401);
  });

  it('returns the saved gender or null and rejects invalid values', async () => {
    prismaMock.user.findUnique.mockResolvedValueOnce({ gender: 'female' });
    const getRes = await app.inject({
      method: 'GET',
      url: '/api/v1/profile/gender',
      headers: { 'x-anonymous-id': 'anon-gender-reader' },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json()).toEqual({ gender: 'female' });

    const badRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/profile/gender',
      headers: { 'x-anonymous-id': 'anon-gender-reader' },
      payload: { gender: 'invalid' },
    });
    expect(badRes.statusCode).toBe(400);

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/profile/gender',
      headers: { 'x-anonymous-id': 'anon-gender-reader' },
      payload: { gender: 'male' },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json()).toEqual({ gender: 'male' });
    expect(prismaMock.user.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ gender: 'male' }),
      create: expect.objectContaining({ gender: 'male' }),
    }));
  });
});
