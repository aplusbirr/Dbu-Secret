import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
    updateMany: vi.fn(),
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
    prismaMock.user.upsert.mockReset().mockResolvedValue({ id: 'user-1', gender: null, genderChangedAt: null });
    prismaMock.user.updateMany.mockReset().mockResolvedValue({ count: 1 });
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
    expect(getRes.json()).toEqual({ gender: 'female', nextChangeAt: null });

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
    expect(putRes.json()).toEqual({ gender: 'male', nextChangeAt: null });
    expect(prismaMock.user.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ gender: 'male' }),
    }));
  });

  const DAY = 24 * 60 * 60 * 1000;
  const put = (gender: string | null) =>
    app.inject({ method: 'PUT', url: '/api/v1/profile/gender', headers: { 'x-anonymous-id': 'anon-gender-changer' }, payload: { gender } });
  const stored = (gender: string | null, changedDaysAgo: number | null) =>
    prismaMock.user.upsert.mockResolvedValue({
      id: 'user-1',
      gender,
      genderChangedAt: changedDaysAgo === null ? null : new Date(Date.now() - changedDaysAgo * DAY),
    });

  it('lets the first choice be made without using up the month’s change', async () => {
    stored(null, null);
    expect((await put('female')).json()).toEqual({ gender: 'female', nextChangeAt: null });
    expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', gender: null, genderChangedAt: null },
      data: { gender: 'female' },
    });
  });

  it('dates a change and says when the next one is allowed', async () => {
    stored('female', null);
    const res = await put('male');
    expect(res.statusCode).toBe(200);
    const { data } = prismaMock.user.updateMany.mock.calls[0]![0] as { data: { gender: string; genderChangedAt: Date } };
    expect(data.gender).toBe('male');
    expect(Date.parse(res.json().nextChangeAt)).toBe(data.genderChangedAt.getTime() + 30 * DAY);
  });

  it.each([['male'], [null]])('refuses a second change within 30 days, including to %s', async (next) => {
    stored('female', 29);
    const res = await put(next);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('gender_locked');
    expect(Date.parse(res.json().error.nextChangeAt)).toBeGreaterThan(Date.now());
    expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
  });

  it('also refuses choosing again right after removing it', async () => {
    stored(null, 1);
    expect((await put('male')).statusCode).toBe(409);
  });

  it('allows another change after 30 days, and saving the same value any time', async () => {
    stored('female', 31);
    expect((await put('male')).statusCode).toBe(200);
    prismaMock.user.updateMany.mockClear();
    stored('female', 1);
    expect((await put('female')).statusCode).toBe(200);
    expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
  });

  it('refuses the loser when two changes arrive together', async () => {
    stored('female', null);
    prismaMock.user.updateMany.mockResolvedValue({ count: 0 });
    expect((await put('male')).statusCode).toBe(409);
  });
});
