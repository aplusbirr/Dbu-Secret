import Fastify, { type FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  admin: { findUnique: vi.fn() },
  user: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  confession: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  category: { findMany: vi.fn() },
  comment: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  report: { updateMany: vi.fn() },
  moderationAction: { create: vi.fn(), createMany: vi.fn() },
  auditLog: { create: vi.fn(), createMany: vi.fn() },
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
}));

const { BOT_TOKEN } = vi.hoisted(() => ({ BOT_TOKEN: '4242:secret-bot-token' }));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  Prisma: { join: (values: unknown[]) => values, TransactionIsolationLevel: { Serializable: 'Serializable' } },
}));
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
  prismaMock.$queryRaw.mockResolvedValue([]);
  app = await buildApp();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

describe('community member count', () => {
  it('loads and saves the admin-controlled home member count', async () => {
    const headers = signedInAs('admin');
    prismaMock.$queryRaw.mockResolvedValueOnce([{ config: { enabled: true, count: 1250 } }]);
    prismaMock.user.count.mockResolvedValue(43);

    const loaded = await app.inject({
      method: 'GET',
      url: '/api/v1/staff/community-stats',
      headers,
    });
    expect(loaded.statusCode).toBe(200);
    expect(loaded.json()).toEqual({ enabled: true, count: 1250, hourlyIncrease: 0, realCount: 43 });

    const saved = await app.inject({
      method: 'PUT',
      url: '/api/v1/staff/community-stats',
      headers,
      payload: { enabled: false, count: 2400 },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ ok: true, enabled: false, count: 2400, hourlyIncrease: 0, realCount: 43 });
    expect(prismaMock.$executeRaw).toHaveBeenCalled();
  });

  it('rejects invalid member counts', async () => {
    const headers = signedInAs('admin');
    const response = await app.inject({
      method: 'PUT',
      url: '/api/v1/staff/community-stats',
      headers,
      payload: { enabled: true, count: -1 },
    });
    expect(response.statusCode).toBe(400);
  });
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

  describe('admin confession cleanup', () => {
    it('previews matching confessions with UTC date boundaries and rejects moderators', async () => {
      const moderatorHeaders = signedInAs('moderator');
      const denied = await app.inject({
        method: 'GET',
        url: '/api/v1/staff/confessions/cleanup/preview?from=2026-03-04&to=2026-03-05',
        headers: moderatorHeaders,
      });
      expect(denied.statusCode).toBe(403);

      const headers = signedInAs('admin');
      prismaMock.confession.count.mockResolvedValue(0);
      prismaMock.confession.findMany.mockResolvedValue([]);
      prismaMock.category.findMany.mockResolvedValue([]);
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/staff/confessions/cleanup/preview?from=2026-03-04&to=2026-03-05&status=all&source=web&category=none',
        headers,
      });

      expect(response.statusCode).toBe(200);
      expect(prismaMock.confession.count).toHaveBeenCalledWith({
        where: {
          status: { not: 'removed' },
          createdAt: { gte: new Date('2026-03-04T00:00:00.000Z'), lt: new Date('2026-03-06T00:00:00.000Z') },
          categoryId: null,
          author: { is: { telegramId: { lt: 0n } } },
        },
      });
      expect(response.json()).toMatchObject({ count: 0, items: [], categories: [] });
    });

    it('searches by exact confession number or all keyword terms', async () => {
      const headers = signedInAs('admin');
      prismaMock.confession.count.mockResolvedValue(0);
      prismaMock.confession.findMany.mockResolvedValue([]);
      prismaMock.category.findMany.mockResolvedValue([]);

      const byNumber = await app.inject({
        method: 'GET',
        url: '/api/v1/staff/confessions/cleanup/preview?search=%230006',
        headers,
      });
      expect(byNumber.statusCode).toBe(200);
      expect(prismaMock.confession.count.mock.calls[0]?.[0].where).toEqual({
        status: 'published',
        confessionNumber: 6,
      });

      const byKeywords = await app.inject({
        method: 'GET',
        url: '/api/v1/staff/confessions/cleanup/preview?search=first+year',
        headers,
      });
      expect(byKeywords.statusCode).toBe(200);
      expect(prismaMock.confession.count.mock.calls[1]?.[0].where).toEqual({
        status: 'published',
        AND: [
          { content: { contains: 'first', mode: 'insensitive' } },
          { content: { contains: 'year', mode: 'insensitive' } },
        ],
      });
    });

    it('rejects invalid or oversized cleanup searches', async () => {
      const headers = signedInAs('admin');
      const invalid = await app.inject({
        method: 'GET',
        url: '/api/v1/staff/confessions/cleanup/preview?search=999999999999999999999999',
        headers,
      });
      const oversized = await app.inject({
        method: 'GET',
        url: `/api/v1/staff/confessions/cleanup/preview?search=${'a'.repeat(101)}`,
        headers,
      });

      expect(invalid.statusCode).toBe(400);
      expect(oversized.statusCode).toBe(400);
      expect(prismaMock.confession.count).not.toHaveBeenCalled();
    });

    it('requires exact confirmation before starting the transaction', async () => {
      const headers = signedInAs('admin');
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/staff/confessions/cleanup/remove',
        headers,
        payload: {
          filters: { status: 'published', source: 'all' },
          expectedCount: 2,
          confirmation: 'REMOVE 1',
        },
      });

      expect(response.statusCode).toBe(400);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('rejects a stale preview count without removing any records', async () => {
      const headers = signedInAs('admin');
      prismaMock.confession.findMany.mockResolvedValue([{ id: 'confession-1' }]);
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/staff/confessions/cleanup/remove',
        headers,
        payload: {
          filters: { status: 'published', source: 'all', search: '#0006' },
          expectedCount: 2,
          confirmation: 'REMOVE 2',
        },
      });

      expect(response.statusCode).toBe(409);
      expect(prismaMock.confession.findMany).toHaveBeenCalledWith({
        where: { status: 'published', confessionNumber: 6 },
        select: { id: true },
      });
      expect(prismaMock.confession.updateMany).not.toHaveBeenCalled();
      expect(response.json().error.code).toBe('preview_stale');
    });

    it('soft-removes exactly the previewed records and resolves reports with audit entries', async () => {
      const headers = signedInAs('admin');
      prismaMock.confession.findMany.mockResolvedValue([{ id: 'confession-1' }, { id: 'confession-2' }]);
      prismaMock.confession.updateMany.mockResolvedValue({ count: 2 });
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/staff/confessions/cleanup/remove',
        headers,
        payload: {
          filters: { status: 'published', source: 'all' },
          expectedCount: 2,
          confirmation: 'REMOVE 2',
        },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ok: true, removed: 2 });
      expect(prismaMock.confession.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['confession-1', 'confession-2'] }, status: { not: 'removed' } },
        data: { status: 'removed' },
      });
      expect(prismaMock.report.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { confessionId: { in: ['confession-1', 'confession-2'] }, status: { in: ['open', 'reviewing'] } },
      }));
      expect(prismaMock.moderationAction.createMany).toHaveBeenCalledWith({
        data: ['confession-1', 'confession-2'].map((confessionId) => ({
          confessionId,
          adminId: 'admin-1',
          action: 'remove',
          note: 'Bulk removed from admin cleanup.',
        })),
      });
      expect(prismaMock.auditLog.createMany).toHaveBeenCalled();
    });

    it('removes a single confession from cleanup and resolves its open reports', async () => {
      const headers = signedInAs('admin');
      prismaMock.confession.findUnique.mockResolvedValue({ id: 'confession-9', status: 'published' });

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/staff/confessions/confession-9/remove',
        headers,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ok: true, id: 'confession-9', status: 'removed' });
      expect(prismaMock.report.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { confessionId: 'confession-9', status: 'open' },
      }));
    });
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

  it('shows admins the @username and name Telegram signed, and nothing for web visitors', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.count.mockResolvedValue(2);
    prismaMock.user.findMany.mockResolvedValue([
      {
        ...TELEGRAM_USER,
        telegramUsername: 'abebe_k',
        telegramFirstName: 'Abebe',
        telegramLastName: 'Kebede',
        language: 'en',
        isBanned: false,
        createdAt: new Date('2026-12-02T08:00:00Z'),
        confessions: [],
      },
      {
        ...WEB_USER,
        telegramUsername: null,
        telegramFirstName: null,
        telegramLastName: null,
        language: 'en',
        isBanned: false,
        createdAt: new Date('2026-12-02T09:00:00Z'),
        confessions: [],
      },
    ]);

    prismaMock.$queryRaw.mockResolvedValue([
      { authorId: 'user-tg', kind: 'like', count: 3 },
      { authorId: 'user-tg', kind: 'sad', count: 1 },
    ]);

    const res = await app.inject({ method: 'GET', url: '/api/v1/staff/users', headers });

    const [telegram, web] = res.json().items;
    expect(telegram).toMatchObject({ kind: 'telegram', username: 'abebe_k', name: 'Abebe Kebede', reactions: 4 });
    expect(web).toMatchObject({ kind: 'web', username: null, name: null, reactions: 0 });
  });

  it('finds Telegram accounts by @username or name', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.count.mockResolvedValue(0);
    prismaMock.user.findMany.mockResolvedValue([]);

    const res = await app.inject({ method: 'GET', url: '/api/v1/staff/users?search=%40Abebe&kind=web', headers });

    expect(res.statusCode).toBe(200);
    // Text only matches what Telegram signed, so web visitors are never searched, whichever tab is open.
    expect(prismaMock.user.findMany.mock.calls[0]?.[0].where).toEqual({
      telegramId: { gt: 0n },
      OR: [
        { telegramUsername: { contains: 'Abebe', mode: 'insensitive' } },
        { telegramFirstName: { contains: 'Abebe', mode: 'insensitive' } },
        { telegramLastName: { contains: 'Abebe', mode: 'insensitive' } },
      ],
    });
  });

  it('still finds one account by its Telegram ID', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.count.mockResolvedValue(0);
    prismaMock.user.findMany.mockResolvedValue([]);

    await app.inject({ method: 'GET', url: '/api/v1/staff/users?search=700000001&status=active', headers });

    expect(prismaMock.user.findMany.mock.calls[0]?.[0].where).toEqual({ telegramId: 700000001n, isBanned: false });
  });

  it('rejects a search that is too long', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/staff/users?search=${'a'.repeat(65)}`,
      headers: signedInAs('admin'),
    });
    expect(res.statusCode).toBe(400);
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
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
    // The name and username are kept for the list; the bio and photo are not.
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: TELEGRAM_USER.id },
      data: { telegramUsername: 'abebe_k', telegramFirstName: 'Abebe', telegramLastName: 'Kebede' },
    });
  });

  it('explains when Telegram will not describe the account, and still records the lookup', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.findUnique.mockResolvedValue(TELEGRAM_USER);
    fakeTelegram({ ok: false, error_code: 400, description: 'Bad Request: chat not found' });

    const res = await app.inject({ method: 'POST', url: `/api/v1/staff/users/${TELEGRAM_USER.id}/telegram`, headers });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ telegramId: '700000001', reachable: false, reason: 'not_started' });
    expect(prismaMock.auditLog.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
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

describe('POST /staff/users/:id/message', () => {
  /** Answers sendMessage with the given Bot API reply and records what was sent. */
  function fakeSend(answer: unknown) {
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => json(answer));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }
  const sentBody = (fetchMock: ReturnType<typeof fakeSend>) => JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));

  it('delivers a message from the team through the bot and records it', async () => {
    const headers = signedInAs('admin');
    prismaMock.user.findUnique.mockResolvedValue({ ...TELEGRAM_USER, language: 'en' });
    const fetchMock = fakeSend({ ok: true, result: { message_id: 9 } });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/staff/users/${TELEGRAM_USER.id}/message`,
      headers,
      payload: { text: '  Please stop posting names of lecturers.  ' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ delivered: true });
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/sendMessage$/);
    expect(sentBody(fetchMock)).toMatchObject({
      chat_id: '700000001',
      text: '📩 Message from the DBU Secret team\n\nPlease stop posting names of lecturers.',
    });
    // Plain text: what the admin types is never read as formatting.
    expect(sentBody(fetchMock).parse_mode).toBeUndefined();
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'message_user', entity: 'user', entityId: TELEGRAM_USER.id },
    });
    expect(res.body).not.toContain(BOT_TOKEN);
  });

  it('writes the header in the student’s language', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TELEGRAM_USER, language: 'am' });
    const fetchMock = fakeSend({ ok: true, result: { message_id: 10 } });

    await app.inject({
      method: 'POST',
      url: `/api/v1/staff/users/${TELEGRAM_USER.id}/message`,
      headers: signedInAs('super_admin'),
      payload: { text: 'ሰላም' },
    });

    expect(sentBody(fetchMock).text).toBe('📩 ከDBU Secret ቡድን የተላከ መልእክት\n\nሰላም');
  });

  it('says so when the person never started the bot, and records nothing', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...TELEGRAM_USER, language: 'en' });
    fakeSend({ ok: false, error_code: 403, description: "Forbidden: bot can't initiate conversation with a user" });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/staff/users/${TELEGRAM_USER.id}/message`,
      headers: signedInAs('admin'),
      payload: { text: 'Hello' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ delivered: false, reason: 'not_started' });
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('has no chat to send to for a web visitor', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...WEB_USER, language: 'en' });
    const fetchMock = fakeSend({ ok: true, result: {} });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/staff/users/${WEB_USER.id}/message`,
      headers: signedInAs('admin'),
      payload: { text: 'Hello' },
    });

    expect(res.statusCode).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([[''], ['   '], ['x'.repeat(1001)], [42]])('rejects the message %j', async (text) => {
    const fetchMock = fakeSend({ ok: true, result: {} });
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/staff/users/${TELEGRAM_USER.id}/message`,
      headers: signedInAs('admin'),
      payload: { text },
    });

    expect(res.statusCode).toBe(400);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not available to moderators', async () => {
    const fetchMock = fakeSend({ ok: true, result: {} });
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/staff/users/${TELEGRAM_USER.id}/message`,
      headers: signedInAs('moderator'),
      payload: { text: 'Hello' },
    });

    expect(res.statusCode).toBe(403);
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

describe('admin reply moderation', () => {
  it('shows replies with commenter profiles and audit-logs the admin view', async () => {
    const headers = signedInAs('admin');
    prismaMock.confession.findUnique.mockResolvedValue({ id: 'conf-1' });
    prismaMock.comment.findMany.mockResolvedValue([
      {
        id: 'comment-1',
        content: 'Please stop messaging me.',
        status: 'published',
        createdAt: new Date('2026-12-05T10:00:00Z'),
        author: {
          id: TELEGRAM_USER.id,
          alias: 'Quiet Cedar 123456',
          telegramId: TELEGRAM_USER.telegramId,
          telegramUsername: 'abebe_k',
          telegramFirstName: 'Abebe',
          telegramLastName: 'Kebede',
          isBanned: false,
        },
      },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/staff/confessions/conf-1/comments',
      headers,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().items[0]).toMatchObject({
      id: 'comment-1',
      content: 'Please stop messaging me.',
      commenter: {
        id: TELEGRAM_USER.id,
        alias: 'Quiet Cedar 123456',
        name: 'Abebe Kebede',
        username: 'abebe_k',
        telegramId: '700000001',
        kind: 'telegram',
        isBanned: false,
      },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'view_confession_comments', entity: 'confession', entityId: 'conf-1' },
    });
  });

  it('does not expose commenter profiles to moderators', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/staff/confessions/conf-1/comments',
      headers: signedInAs('moderator'),
    });

    expect(res.statusCode).toBe(403);
    expect(prismaMock.comment.findMany).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  describe('GET /staff/comments', () => {
    const CONFESSION_TEXT = 'I have been carrying this for a long time. '.repeat(5);
    const WRITER_ID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

    function oneReply() {
      prismaMock.comment.count.mockResolvedValue(1);
      prismaMock.comment.findMany.mockResolvedValue([
        {
          id: 'comment-1',
          content: 'Please stop messaging me.',
          status: 'published',
          createdAt: new Date('2026-12-05T10:00:00Z'),
          author: {
            id: TELEGRAM_USER.id,
            alias: 'Quiet Cedar 123456',
            telegramId: TELEGRAM_USER.telegramId,
            telegramUsername: 'abebe_k',
            telegramFirstName: 'Abebe',
            telegramLastName: 'Kebede',
            isBanned: false,
          },
          confession: {
            id: 'conf-1',
            confessionNumber: 12,
            status: 'published',
            content: CONFESSION_TEXT,
            createdAt: new Date('2026-12-01T09:00:00Z'),
            category: { nameEn: 'Love', nameAm: 'ፍቅር' },
          },
        },
      ]);
    }

    it('lists the newest replies across confessions with writer and confession', async () => {
      const headers = signedInAs('admin');
      oneReply();

      const res = await app.inject({ method: 'GET', url: '/api/v1/staff/comments', headers });

      expect(res.statusCode).toBe(200);
      const args = prismaMock.comment.findMany.mock.calls[0]?.[0];
      expect(args).toMatchObject({ where: { status: 'published' }, orderBy: { createdAt: 'desc' }, skip: 0, take: 25 });
      const body = res.json();
      expect(body).toMatchObject({ total: 1, page: 1, pageSize: 25 });
      expect(body.items[0]).toEqual({
        id: 'comment-1',
        content: 'Please stop messaging me.',
        status: 'published',
        createdAt: '2026-12-05T10:00:00.000Z',
        asConfessor: false,
        media: null,
        replyTo: null,
        commenter: {
          id: TELEGRAM_USER.id,
          alias: 'Quiet Cedar 123456',
          name: 'Abebe Kebede',
          username: 'abebe_k',
          telegramId: '700000001',
          kind: 'telegram',
          isBanned: false,
        },
        confession: {
          id: 'conf-1',
          number: 12,
          status: 'published',
          content: CONFESSION_TEXT,
          createdAt: '2026-12-01T09:00:00.000Z',
          category: { nameEn: 'Love', nameAm: 'ፍቅር' },
        },
      });
      expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
        data: { adminId: 'admin-1', action: 'view_comments', entity: 'comment', entityId: null },
      });
    });

    it('filters to one writer, in every status', async () => {
      const headers = signedInAs('super_admin');
      oneReply();

      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/staff/comments?status=all&userId=${WRITER_ID}&page=2`,
        headers,
      });

      expect(res.statusCode).toBe(200);
      const args = prismaMock.comment.findMany.mock.calls[0]?.[0];
      expect(args.where).toEqual({ authorId: WRITER_ID });
      expect(args.skip).toBe(25);
      expect(prismaMock.comment.count).toHaveBeenCalledWith({ where: { authorId: WRITER_ID } });
      expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
        data: { adminId: 'admin-1', action: 'view_comments', entity: 'comment', entityId: WRITER_ID },
      });
    });

    it('shows a web visitor without a Telegram identity, and a missing writer as null', async () => {
      const headers = signedInAs('admin');
      prismaMock.comment.count.mockResolvedValue(2);
      prismaMock.comment.findMany.mockResolvedValue([
        {
          id: 'comment-web',
          content: 'hey',
          status: 'removed',
          createdAt: new Date('2026-12-05T09:00:00Z'),
          author: {
            id: WEB_USER.id,
            alias: 'Calm River 1',
            telegramId: WEB_USER.telegramId,
            telegramUsername: 'should-not-show',
            telegramFirstName: 'Hidden',
            telegramLastName: null,
            isBanned: true,
          },
          confession: { id: 'conf-2', confessionNumber: null, status: 'removed', content: 'short', createdAt: new Date('2026-12-02T09:00:00Z'), category: null },
        },
        {
          id: 'comment-orphan',
          content: 'ghost',
          status: 'published',
          createdAt: new Date('2026-12-05T08:00:00Z'),
          author: null,
          confession: { id: 'conf-2', confessionNumber: null, status: 'removed', content: 'short', createdAt: new Date('2026-12-02T09:00:00Z'), category: null },
        },
      ]);

      const res = await app.inject({ method: 'GET', url: '/api/v1/staff/comments?status=all', headers });

      expect(res.statusCode).toBe(200);
      const [web, orphan] = res.json().items;
      expect(web.commenter).toEqual({
        id: WEB_USER.id,
        alias: 'Calm River 1',
        name: null,
        username: null,
        telegramId: null,
        kind: 'web',
        isBanned: true,
      });
      expect(web.confession).toEqual({
        id: 'conf-2',
        number: null,
        status: 'removed',
        content: 'short',
        createdAt: '2026-12-02T09:00:00.000Z',
        category: null,
      });
      expect(orphan.commenter).toBeNull();
    });

    it.each([
      ['status=foo'],
      ['page=0'],
      ['page=abc'],
      ['userId=nope'],
    ])('rejects a bad filter (%s) with 400', async (query) => {
      const headers = signedInAs('admin');

      const res = await app.inject({ method: 'GET', url: `/api/v1/staff/comments?${query}`, headers });

      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('validation_error');
      expect(prismaMock.comment.findMany).not.toHaveBeenCalled();
    });

    it('keeps the reply list admin-only', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/staff/comments',
        headers: signedInAs('moderator'),
      });

      expect(res.statusCode).toBe(403);
      expect(prismaMock.comment.findMany).not.toHaveBeenCalled();
      expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
    });

    it('filters replies by text, confession number, or writer when search is provided', async () => {
      const headers = signedInAs('admin');
      prismaMock.comment.count.mockResolvedValue(0);
      prismaMock.comment.findMany.mockResolvedValue([]);

      const numRes = await app.inject({
        method: 'GET',
        url: '/api/v1/staff/comments?search=%2312',
        headers,
      });
      expect(numRes.statusCode).toBe(200);
      const args = prismaMock.comment.findMany.mock.calls[0]?.[0];
      expect(args.where.OR).toEqual(
        expect.arrayContaining([{ confession: { confessionNumber: 12 } }]),
      );

      const longRes = await app.inject({
        method: 'GET',
        url: `/api/v1/staff/comments?search=${'a'.repeat(65)}`,
        headers,
      });
      expect(longRes.statusCode).toBe(400);
    });
  });

  it('removes a reply and records the action', async () => {
    prismaMock.comment.findUnique.mockResolvedValue({ id: 'comment-1', status: 'published' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/comments/comment-1/remove',
      headers: signedInAs('admin'),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, id: 'comment-1', status: 'removed' });
    expect(prismaMock.comment.update).toHaveBeenCalledWith({
      where: { id: 'comment-1' },
      data: { status: 'removed' },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'remove_comment', entity: 'comment', entityId: 'comment-1' },
    });
  });

  it('soft-removes a confession and resolves its open reports', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({ id: 'conf-1', status: 'published' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/confessions/conf-1/remove',
      headers: signedInAs('super_admin'),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, id: 'conf-1', status: 'removed' });
    expect(prismaMock.confession.update).toHaveBeenCalledWith({
      where: { id: 'conf-1' },
      data: { status: 'removed' },
    });
    expect(prismaMock.report.updateMany).toHaveBeenCalledWith({
      where: { confessionId: 'conf-1', status: 'open' },
      data: expect.objectContaining({ status: 'resolved', resolvedAt: expect.any(Date) }),
    });
    expect(prismaMock.moderationAction.create).toHaveBeenCalledWith({
      data: { confessionId: 'conf-1', adminId: 'admin-1', action: 'remove' },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-1', action: 'remove_confession', entity: 'confession', entityId: 'conf-1' },
    });
  });

  it('keeps confession removal admin-only', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/confessions/conf-1/remove',
      headers: signedInAs('moderator'),
    });

    expect(res.statusCode).toBe(403);
    expect(prismaMock.confession.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.confession.update).not.toHaveBeenCalled();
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
