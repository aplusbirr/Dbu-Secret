import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@dbu/database', () => ({ prisma: prismaMock, Prisma: { join: (values: unknown[]) => values } }));
vi.mock('../apps/api/src/env.js', () => ({ env: { TELEGRAM_BOT_TOKEN: 'test-token' } }));
vi.mock('../apps/api/src/telegramAuth.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../apps/api/src/telegramAuth.js')>()),
  verifyInitData: (raw: string) => raw === 'valid-init-data'
    ? { telegramId: 77n, language: 'en', isTelegram: true }
    : raw === 'init-data-with-profile'
      ? { telegramId: 78n, language: 'am', isTelegram: true, profile: { username: 'sara_t', firstName: 'Sara', lastName: null } }
      : null,
}));

import { profileRoutes } from '../apps/api/src/routes/profile';

describe('unique account usernames', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.upsert.mockResolvedValue({ id: 'user-77' });
    prismaMock.$queryRaw.mockResolvedValue([]);
    prismaMock.$executeRaw.mockResolvedValue(1);
    prismaMock.$transaction.mockImplementation((work: (tx: typeof prismaMock) => unknown) => work(prismaMock));
  });

  it('keeps the @username and name Telegram signed, for admins', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ alias: 'Quiet Cedar 204204' });
    const app = Fastify();
    await app.register(profileRoutes);

    await app.inject({ method: 'GET', url: '/alias', headers: { 'x-telegram-init-data': 'init-data-with-profile' } });

    const profile = { telegramUsername: 'sara_t', telegramFirstName: 'Sara', telegramLastName: null };
    expect(prismaMock.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { telegramId: 78n },
        update: profile,
        create: { telegramId: 78n, language: 'am', ...profile },
      }),
    );
    await app.close();
  });

  it('tells a student how many reactions their own confessions got, by kind', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-77' });
    prismaMock.$queryRaw.mockResolvedValue([
      { authorId: 'user-77', kind: 'like', count: 7 },
      { authorId: 'user-77', kind: 'cry', count: 2 },
      { authorId: 'user-77', kind: 'nonsense', count: 99 },
    ]);
    const app = Fastify();
    await app.register(profileRoutes);

    const result = await app.inject({ method: 'GET', url: '/reactions', headers: { 'x-telegram-init-data': 'valid-init-data' } });

    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ total: 9, byKind: { like: 7, love: 0, dislike: 0, haha: 0, sad: 0, cry: 2, vomit: 0, middle: 0, angry: 0, wow: 0, clap: 0, fire: 0 } });
    await app.close();
  });

  it('answers zero for a student who has not posted, and 401 for no identity', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const app = Fastify();
    await app.register(profileRoutes);

    const none = await app.inject({ method: 'GET', url: '/reactions', headers: { 'x-telegram-init-data': 'valid-init-data' } });
    expect(none.json()).toEqual({ total: 0, byKind: { like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0, middle: 0, angry: 0, wow: 0, clap: 0, fire: 0 } });
    expect((await app.inject({ method: 'GET', url: '/reactions' })).statusCode).toBe(401);
    await app.close();
  });

  it('creates one persistent username when an account does not have one yet', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.updateMany.mockResolvedValue({ count: 1 });
    const app = Fastify();
    await app.register(profileRoutes);

    const result = await app.inject({
      method: 'GET',
      url: '/alias',
      headers: { 'x-telegram-init-data': 'valid-init-data' },
    });

    expect(result.statusCode).toBe(200);
    const alias = result.json().alias;
    expect(alias).toMatch(/^[A-Za-z]+ [A-Za-z]+ \d{6}$/);
    expect(prismaMock.$executeRaw).toHaveBeenCalled();
    expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-77', alias: null },
      data: { alias, aliasKey: alias.toLowerCase() },
    });
    await app.close();
  });

  it('rejects usernames already held by another account, regardless of case', async () => {
    prismaMock.$queryRaw.mockResolvedValue([{ userId: 'other-user' }]);
    const app = Fastify();
    await app.register(profileRoutes);

    const result = await app.inject({
      method: 'PUT',
      url: '/alias',
      headers: { 'x-telegram-init-data': 'valid-init-data' },
      payload: { alias: 'Quiet   Fox' },
    });

    expect(result.statusCode).toBe(409);
    expect(prismaMock.$queryRaw).toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    await app.close();
  });

  it('saves normalized usernames after checking global availability', async () => {
    prismaMock.user.update.mockResolvedValue({});
    const app = Fastify();
    await app.register(profileRoutes);

    const result = await app.inject({
      method: 'PUT',
      url: '/alias',
      headers: { 'x-telegram-init-data': 'valid-init-data' },
      payload: { alias: '  Amber   Falcon  ' },
    });

    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ alias: 'Amber Falcon' });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'user-77' },
      data: {
        alias: 'Amber Falcon',
        aliasKey: 'amber falcon',
        aliasChangedAt: expect.any(Date),
      },
    });
    expect(prismaMock.$executeRaw).toHaveBeenCalled();
    await app.close();
  });
});
