import Fastify, { type FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  admin: { findUnique: vi.fn() },
  user: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  confession: { findUnique: vi.fn(), groupBy: vi.fn() },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(),
}));

const { BOT_TOKEN } = vi.hoisted(() => ({ BOT_TOKEN: '4242:secret-bot-token' }));

vi.mock('@dbu/database', () => ({ prisma: prismaMock }));
vi.mock('../apps/api/src/env.js', () => ({ env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: BOT_TOKEN } }));
vi.mock('../apps/api/src/media.js', () => ({ mediaForStaff: vi.fn(async () => null) }));

import { staffRoutes } from '../apps/api/src/routes/staff';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const TELEGRAM_USER = { id: 'user-tg', telegramId: 700000001n };
const WEB_USER = { id: 'user-web', telegramId: -123456789n };

let app: FastifyInstance;

async function buildApp() {
  const server = Fastify();
  await server.register(jwt, { secret: 'test-secret' });
  await server.register(staffRoutes, { prefix: '/api/v1/staff' });
  await server.ready();
  return server;
}

function signedInAs(role: 'moderator' | 'admin' | 'super_admin') {
  prismaMock.admin.findUnique.mockResolvedValue({ id: 'admin-1', username: 'owner', role, isActive: true });
  return { authorization: `Bearer ${app.jwt.sign({ sub: 'admin-1' })}` };
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
}

/** A stand-in for the Telegram Bot API, keyed by method name. */
function fakeTelegram(chat: unknown) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/getChat')) return json(chat);
    if (url.endsWith('/getFile')) return json({ ok: true, result: { file_path: 'profile_photos/file_7.jpg', file_size: JPEG.length } });
    if (url.includes('/file/bot')) return new Response(JPEG);
    return json({ ok: false, error_code: 404, description: 'Not Found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(async () => {
  for (const group of Object.values(prismaMock)) {
    if (typeof group === 'function') group.mockReset();
    else for (const fn of Object.values(group)) fn.mockReset();
  }
  prismaMock.$transaction.mockImplementation(async (work: (tx: typeof prismaMock) => Promise<unknown>) => work(prismaMock));
  prismaMock.confession.groupBy.mockResolvedValue([]);
  app = await buildApp();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

describe('GET /staff/users', () => {
  it('lists web visitors apart from Telegram accounts, without a Telegram ID', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.count.mockResolvedValueOnce(1).mockResolvedValueOnce(4).mockResolvedValueOnce(1);
    prismaMock.user.findMany.mockResolvedValue([
      { ...WEB_USER, language: 'en', isBanned: false, createdAt: new Date('2026-12-01T08:00:00Z'), confessions: [] },
    ]);
    prismaMock.confession.groupBy.mockResolvedValue([
      { authorId: WEB_USER.id, status: 'rejected', _count: { _all: 2 } },
      { authorId: WEB_USER.id, status: 'pending', _count: { _all: 1 } },
    ]);

    const res = await app.inject({ method: 'GET', url: '/api/v1/staff/users?kind=web&status=all&page=1', headers });

    expect(res.statusCode).toBe(200);
    expect(prismaMock.user.findMany.mock.calls[0]?.[0].where).toEqual({ telegramId: { lt: 0n } });
    const body = res.json();
    expect(body.counts).toEqual({ telegram: 4, web: 1 });
    expect(body.items).toEqual([
      expect.objectContaining({
        id: WEB_USER.id,
        kind: 'web',
        telegramId: null,
        posts: { total: 3, published: 0, rejected: 2, removed: 0, waiting: 1 },
      }),
    ]);
  });

  it('marks Telegram accounts and keeps the status filter in every count', async () => {
    const headers = signedInAs('super_admin');
    prismaMock.user.count.mockResolvedValue(0);
    prismaMock.user.findMany.mockResolvedValue([
      { ...TELEGRAM_USER, language: 'am', isBanned: true, createdAt: new Date('2026-12-02T08:00:00Z'), confessions: [] },
    ]);

    const res = await app.inject({ method: 'GET', url: '/api/v1/staff/users?kind=telegram&status=banned', headers });

    expect(res.statusCode).toBe(200);
    expect(prismaMock.user.findMany.mock.calls[0]?.[0].where).toEqual({ telegramId: { gt: 0n }, isBanned: true });
    for (const [args] of prismaMock.user.count.mock.calls) expect(args.where.isBanned).toBe(true);
    expect(res.json().items[0]).toMatchObject({ kind: 'telegram', telegramId: '700000001', isBanned: true });
  });

  it('rejects an unknown account kind', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/staff/users?kind=bots', headers: signedInAs('admin') });
    expect(res.statusCode).toBe(400);
  });

  it('is for admins only', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/staff/users', headers: signedInAs('moderator') });
    expect(res.statusCode).toBe(403);
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });
});

describe('POST /staff/users/:id/telegram', () => {
  it('shows who is behind a Telegram account and records the lookup', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.findUnique.mockResolvedValue(TELEGRAM_USER);
    const fetchMock = fakeTelegram({
      ok: true,
      result: {
        id: 700000001,
        type: 'private',
        first_name: 'Abebe',
        last_name: 'Kebede',
        username: 'abebe_k',
        bio: 'Third-year engineering',
        photo: { small_file_id: 'small-1', big_file_id: 'big-1' },
      },
    });

    const res = await app.inject({ method: 'POST', url: `/api/v1/staff/users/${TELEGRAM_USER.id}/telegram`, headers });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      telegramId: '700000001',
      reachable: true,
      firstName: 'Abebe',
      lastName: 'Kebede',
      username: 'abebe_k',
      bio: 'Third-year engineering',
      photo: `data:image/jpeg;base64,${Buffer.from(JPEG).toString('base64')}`,
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'view_telegram_account', entity: 'user', entityId: TELEGRAM_USER.id },
    });
    expect(fetchMock.mock.calls.map(([url]) => String(url).split('/').pop())).toEqual(['getChat', 'getFile', 'file_7.jpg']);
    // The bot token is used server-side only.
    expect(res.body).not.toContain(BOT_TOKEN);
  });

  it('explains when Telegram will not describe the account, and still records the lookup', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.findUnique.mockResolvedValue(TELEGRAM_USER);
    fakeTelegram({ ok: false, error_code: 400, description: 'Bad Request: chat not found' });

    const res = await app.inject({ method: 'POST', url: `/api/v1/staff/users/${TELEGRAM_USER.id}/telegram`, headers });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ telegramId: '700000001', reachable: false, reason: 'not_started' });
    expect(prismaMock.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ ok: false, error_code: 403, description: 'Forbidden: user is deactivated' }, 'deleted'],
    [{ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, 'blocked'],
    [{ ok: false, error_code: 429, description: 'Too Many Requests: retry after 5' }, 'unavailable'],
  ])('maps Telegram answer %j to %s', async (answer, reason) => {
    const headers = signedInAs('admin');
    prismaMock.user.findUnique.mockResolvedValue(TELEGRAM_USER);
    fakeTelegram(answer);

    const res = await app.inject({ method: 'POST', url: `/api/v1/staff/users/${TELEGRAM_USER.id}/telegram`, headers });
    expect(res.json()).toMatchObject({ reachable: false, reason });
  });

  it('has nothing to look up for a web visitor', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.findUnique.mockResolvedValue(WEB_USER);
    const fetchMock = fakeTelegram({ ok: true, result: {} });

    const res = await app.inject({ method: 'POST', url: `/api/v1/staff/users/${WEB_USER.id}/telegram`, headers });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('web_visitor');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('is not available to moderators', async () => {
    const fetchMock = fakeTelegram({ ok: true, result: {} });
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/staff/users/${TELEGRAM_USER.id}/telegram`,
      headers: signedInAs('moderator'),
    });

    expect(res.statusCode).toBe(403);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('POST /staff/confessions/:id/sender-ban', () => {
  it('bans the sender of a confession without revealing who they are', async () => {
    const headers = signedInAs('admin');
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: TELEGRAM_USER.id });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/confessions/conf-1/sender-ban',
      headers,
      payload: { banned: true },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, id: 'conf-1', banned: true });
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: TELEGRAM_USER.id }, data: { isBanned: true } });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'ban_sender', entity: 'confession', entityId: 'conf-1' },
    });
    expect(res.body).not.toContain(TELEGRAM_USER.id);
  });

  it('lifts the ban the same way', async () => {
    const headers = signedInAs('super_admin');
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: WEB_USER.id });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/confessions/conf-2/sender-ban',
      headers,
      payload: { banned: false },
    });

    expect(res.statusCode).toBe(200);
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: WEB_USER.id }, data: { isBanned: false } });
    expect(prismaMock.auditLog.create.mock.calls[0]?.[0].data.action).toBe('unban_sender');
  });

  it('refuses a confession with no sender on record', async () => {
    const headers = signedInAs('admin');
    prismaMock.confession.findUnique.mockResolvedValue({ authorId: null });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/confessions/conf-3/sender-ban',
      headers,
      payload: { banned: true },
    });

    expect(res.statusCode).toBe(409);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('is not available to moderators', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/confessions/conf-1/sender-ban',
      headers: signedInAs('moderator'),
      payload: { banned: true },
    });

    expect(res.statusCode).toBe(403);
    expect(prismaMock.confession.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});

describe('POST /staff/users/:id/ban', () => {
  it('answers a moderator once, with 403', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/staff/users/${WEB_USER.id}/ban`,
      headers: signedInAs('moderator'),
      payload: { banned: true },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('forbidden');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});
