import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Telegram } from 'telegraf';
import {
  parseBotAdminsConfig,
  resolveBotAlertRecipients,
  resolveBotStaffAccess,
  validateBotAdminInput,
  type BotAdminsConfig,
} from '@dbu/shared';

const store = vi.hoisted(() => ({
  botAdmins: { admins: [] as any[] },
  envAdminIds: ['111'] as string[],
}));

const prismaMock = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(async () => [{ config: store.botAdmins }]),
    $executeRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      const jsonArg = values.find((v) => typeof v === 'string' && v.includes('"admins"')) as string | undefined;
      if (jsonArg) {
        store.botAdmins = JSON.parse(jsonArg);
      }
      return 1;
    }),
    auditLog: { create: vi.fn(async () => ({})) },
    botSession: { upsert: vi.fn(async () => ({})) },
    confession: {
      aggregate: vi.fn(async () => ({ _max: { confessionNumber: 41 } })),
      update: vi.fn(async () => ({})),
    },
    admin: {
      create: vi.fn(async ({ data }: any) => ({
        id: 'staff-new',
        username: data.username,
        role: data.role,
        isActive: true,
        createdAt: new Date('2026-12-07T00:00:00Z'),
      })),
      update: vi.fn(async ({ where }: any) => ({
        id: where.id,
        username: 'co_mod',
        role: 'moderator',
        isActive: true,
        createdAt: new Date('2026-12-07T00:00:00Z'),
      })),
    },
  };
  return {
    tx,
    admin: {
      findUnique: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      upsert: vi.fn(),
    },
    confession: {
      findUnique: vi.fn(),
      findMany: vi.fn(async () => []),
      count: vi.fn(),
      aggregate: vi.fn(async () => ({ _max: { confessionNumber: 41 } })),
      update: vi.fn(async () => ({})),
    },
    report: { count: vi.fn() },
    comment: { findUnique: vi.fn(), update: vi.fn(), count: vi.fn() },
    category: { findMany: vi.fn(), findUnique: vi.fn() },
    auditLog: { create: vi.fn(async () => ({})) },
    $queryRaw: vi.fn(async () => [{ config: store.botAdmins }]),
    $executeRaw: vi.fn(async () => 1),
    $transaction: vi.fn(async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx)),
    readAutoPublish: vi.fn(async () => false),
    createPublishedConfession: vi.fn(),
    createPendingConfession: vi.fn(),
  };
});

const authMock = vi.hoisted(() => ({
  activeAdmin: vi.fn(async () => ({ id: 'admin-super', username: 'owner', role: 'super_admin' })),
}));

const identityMock = vi.hoisted(() => ({
  identityFrom: vi.fn(),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  Prisma: { join: (values: unknown[]) => values, TransactionIsolationLevel: { Serializable: 'Serializable' } },
  PUBLISHING_SETTING_ID: 'publishing',
  readAutoPublish: prismaMock.readAutoPublish,
  createPublishedConfession: prismaMock.createPublishedConfession,
  createPendingConfession: prismaMock.createPendingConfession,
}));

vi.mock('../apps/api/src/env.js', () => ({
  env: {
    JWT_SECRET: 'test-secret',
    TELEGRAM_BOT_TOKEN: '4242:test-token',
    TELEGRAM_BOT_USERNAME: 'dbusecretbot',
    ADMIN_URL: 'https://example.test/admin',
    get ADMIN_TELEGRAM_IDS() {
      return store.envAdminIds;
    },
  },
}));

vi.mock('../apps/api/src/staffAuth.js', () => authMock);
vi.mock('../apps/api/src/requestIdentity.js', () => identityMock);
vi.mock('../apps/api/src/media.js', () => ({ mediaForStaff: vi.fn(async () => null), readMedia: vi.fn(async () => null) }));
vi.mock('../apps/api/src/commentMedia.js', () => ({
  commentMediaLink: vi.fn(async () => null),
  removeCommentMedia: vi.fn(async () => undefined),
  sendCommentMedia: vi.fn(),
  readCommentMedia: vi.fn(async () => null),
}));
vi.mock('../apps/api/src/queueDetails.js', () => ({
  emptyTally: () => ({ total: 0, published: 0, rejected: 0, removed: 0, waiting: 0 }),
  postTallies: vi.fn(async () => new Map()),
}));
vi.mock('../apps/api/src/reactionStats.js', () => ({
  noReactions: () => ({ total: 0, like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0 }),
  reactionsReceived: vi.fn(async () => new Map()),
}));
vi.mock('../apps/api/src/userAliases.js', () => ({
  ensureUsername: vi.fn(async () => 'Quiet Cedar 100'),
  updateUsername: vi.fn(),
  UsernameTakenError: class extends Error {},
  UsernameCooldownError: class extends Error {},
}));

import { staffRoutes } from '../apps/api/src/routes/staff';
import { profileRoutes } from '../apps/api/src/routes/profile';
import { alertAdminsNewConfession } from '../apps/api/src/adminAlerts';
import { notifyAdminsNewReport } from '../apps/api/src/notify';
import { createBot } from '../apps/bot/src/index';
import { memoryStorage } from '../apps/bot/src/storage';

type ApiCall = { method: string; payload: Record<string, any> };

function makeBot(storage = memoryStorage<any>()) {
  const bot = createBot('123456:TEST_token', { storage });
  bot.botInfo = { id: 9001, is_bot: true, first_name: 'DBU Secret', username: 'dbusecretbot' } as never;
  return { bot, storage };
}

function msgUpdate(updateId: number, from: { id: number; first_name: string; username?: string }, text: string, extra: Record<string, unknown> = {}) {
  const command = text.startsWith('/') ? (text.split(/\s/)[0] ?? '') : '';
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 1,
      chat: { id: from.id, type: 'private', first_name: from.first_name },
      from: { is_bot: false, ...from },
      text,
      ...(command ? { entities: [{ type: 'bot_command', offset: 0, length: command.length }] } : {}),
      ...extra,
    },
  };
}

function cbUpdate(updateId: number, from: { id: number; first_name: string; username?: string }, data: string) {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb-${updateId}`,
      from: { is_bot: false, ...from },
      chat_instance: 'private',
      message: {
        message_id: updateId,
        date: 1,
        chat: { id: from.id, type: 'private', first_name: from.first_name },
        from: { id: 9001, is_bot: true, first_name: 'DBU Secret' },
        text: 'Screen',
      },
      data,
    },
  };
}

describe('shared botAdmins helpers', () => {
  it('validates and deduplicates bot admin records and resolves alert recipients by alert kind', () => {
    const valid = validateBotAdminInput({
      telegramId: ' 222333 ',
      label: 'Abebe',
      username: '@abebe_mod',
      role: 'moderator',
      alerts: { confessions: true, reports: false, commentMedia: true },
    });
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;

    const config: BotAdminsConfig = parseBotAdminsConfig({
      admins: [
        { ...valid.value, addedBy: 'owner', addedAt: '2026-12-07T00:00:00Z' },
        {
          telegramId: '444555',
          label: 'Paused Mod',
          username: null,
          role: 'admin',
          isActive: false,
          alerts: { confessions: true, reports: true, commentMedia: true },
          addedBy: 'owner',
          addedAt: '2026-12-07T00:00:00Z',
        },
      ],
    });

    expect(resolveBotAlertRecipients(['111'], config, 'confessions')).toEqual(['111', '222333']);
    expect(resolveBotAlertRecipients(['111'], config, 'reports')).toEqual(['111']);
    expect(resolveBotStaffAccess('111', ['111'], config)).toMatchObject({ isStaff: true, role: 'root' });
    expect(resolveBotStaffAccess(222333, ['111'], config)).toMatchObject({ isStaff: true, role: 'moderator' });
    expect(resolveBotStaffAccess(444555, ['111'], config)).toMatchObject({ isStaff: false, role: null });
  });
});

describe('multi-admin API routes and alerts', () => {
  let botCalls: ApiCall[] = [];
  let fetchCalls: Array<{ url: string; body: any }> = [];

  beforeEach(() => {
    vi.clearAllMocks();
    store.botAdmins = { admins: [] };
    store.envAdminIds = ['111'];
    botCalls = [];
    fetchCalls = [];
    authMock.activeAdmin.mockResolvedValue({ id: 'admin-super', username: 'owner', role: 'super_admin' });
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.upsert.mockResolvedValue({ id: 'u1', language: 'en', isBanned: false });
    prismaMock.confession.count.mockResolvedValue(2);
    prismaMock.report.count.mockResolvedValue(1);
    prismaMock.$queryRaw.mockImplementation(async () => [{ config: store.botAdmins }]);

    vi.stubEnv('ADMIN_TELEGRAM_IDS', '111');
    vi.stubEnv('VITE_ADMIN_IDS', '');
    vi.stubEnv('ADMIN_URL', 'https://example.test/admin');

    vi.spyOn(Telegram.prototype, 'callApi').mockImplementation((async (method: string, payload: unknown) => {
      botCalls.push({ method, payload: payload as Record<string, any> });
      if (method === 'getChat') return { type: 'private', first_name: 'Lookup', username: 'lookup_user' };
      return {};
    }) as never);

    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const parsedBody = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
      fetchCalls.push({ url, body: parsedBody });
      if (url.endsWith('/getChat')) {
        return new Response(JSON.stringify({
          ok: true,
          result: { type: 'private', first_name: 'Selam', last_name: 'T', username: 'selam_mod' },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 10 } }), { status: 200 });
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('allows super_admin to add by @username, update alerts, remove, and create invites while enforcing RBAC for admin', async () => {
    const app = Fastify();
    await app.register(staffRoutes, { prefix: '/api/v1/staff' });

    prismaMock.user.findFirst.mockResolvedValueOnce({
      telegramId: 555666n,
      telegramUsername: 'selam_mod',
      telegramFirstName: 'Selam',
      telegramLastName: 'Tesfaye',
    });

    const addRes = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/bot-admins',
      payload: { identifier: '@selam_mod', role: 'admin', alerts: { confessions: true, reports: false, commentMedia: true } },
    });
    expect(addRes.statusCode).toBe(201);
    expect(addRes.json().admin).toMatchObject({
      telegramId: '555666',
      label: 'Selam Tesfaye',
      username: 'selam_mod',
      role: 'admin',
      isActive: true,
      alerts: { confessions: true, reports: false, commentMedia: true },
    });

    // Regular 'admin' cannot create or modify full 'admin' bot admins, but can create 'moderator'
    authMock.activeAdmin.mockResolvedValue({ id: 'admin-2', username: 'co_admin', role: 'admin' });
    const deniedAdd = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/bot-admins',
      payload: { identifier: '777888', role: 'admin' },
    });
    expect(deniedAdd.statusCode).toBe(403);

    const deniedPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/staff/bot-admins/555666',
      payload: { isActive: false },
    });
    expect(deniedPatch.statusCode).toBe(403);

    const modAdd = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/bot-admins',
      payload: { identifier: '777888', label: 'Night Mod', role: 'moderator' },
    });
    expect(modAdd.statusCode).toBe(201);
    expect(modAdd.json().admin.role).toBe('moderator');

    // Invite link generation
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/bot-admins/invite',
      payload: { role: 'moderator', label: 'Evening Support' },
    });
    expect(inviteRes.statusCode).toBe(201);
    expect(inviteRes.json().link).toMatch(/^https:\/\/t\.me\/dbusecretbot\?start=adm_/);

    // Protected root env admin cannot be deleted
    authMock.activeAdmin.mockResolvedValue({ id: 'admin-super', username: 'owner', role: 'super_admin' });
    const rootDelete = await app.inject({ method: 'DELETE', url: '/api/v1/staff/bot-admins/111' });
    expect(rootDelete.statusCode).toBe(403);

    const delRes = await app.inject({ method: 'DELETE', url: '/api/v1/staff/bot-admins/777888' });
    expect(delRes.statusCode).toBe(200);
    expect(store.botAdmins.admins.map((a) => a.telegramId)).toEqual(['555666']);

    await app.close();
  });

  it('delivers confession and report alerts to multiple active bot admins respecting per-alert toggles', async () => {
    store.botAdmins = {
      admins: [
        {
          telegramId: '222',
          label: 'Active Admin',
          username: 'act',
          role: 'admin',
          isActive: true,
          alerts: { confessions: true, reports: false, commentMedia: true },
          addedBy: 'owner',
          addedAt: '2026-12-07T00:00:00Z',
        },
        {
          telegramId: '333',
          label: 'Paused Admin',
          username: 'paused',
          role: 'moderator',
          isActive: false,
          alerts: { confessions: true, reports: true, commentMedia: true },
          addedBy: 'owner',
          addedAt: '2026-12-07T00:00:00Z',
        },
      ],
    };

    prismaMock.confession.findUnique.mockResolvedValue({
      id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      content: 'Confession text for multi admin alert.',
      language: 'en',
      createdAt: new Date('2026-12-07T10:00:00Z'),
      status: 'pending',
      confessionNumber: null,
      category: null,
      author: null,
    });

    await alertAdminsNewConfession({ confessionId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', source: 'bot' });
    const confessionRecipients = fetchCalls
      .filter((c) => c.url.endsWith('/sendMessage'))
      .map((c) => c.body.chat_id);
    expect(confessionRecipients).toEqual(['111', '222']);

    fetchCalls = [];
    await notifyAdminsNewReport({ number: 15, reason: 'Spam', details: null });
    const reportRecipients = fetchCalls
      .filter((c) => c.url.endsWith('/sendMessage'))
      .map((c) => c.body.chat_id);
    expect(reportRecipients).toEqual(['111']);
  });

  it('exposes live bot-staff membership to the Mini App via GET /profile/staff-access', async () => {
    const app = Fastify();
    await app.register(profileRoutes, { prefix: '/api/v1/profile' });

    store.botAdmins = {
      admins: [{
        telegramId: '888999',
        label: 'Support Mod',
        username: 'supmod',
        role: 'moderator',
        isActive: true,
        alerts: { confessions: true, reports: true, commentMedia: true },
        addedBy: 'owner',
        addedAt: '2026-12-07T00:00:00Z',
      }],
    };

    identityMock.identityFrom.mockReturnValue({ telegramId: 888999n, language: 'en' });
    const staffRes = await app.inject({ method: 'GET', url: '/api/v1/profile/staff-access' });
    expect(staffRes.statusCode).toBe(200);
    expect(staffRes.json()).toEqual({ isBotAdmin: true, role: 'moderator' });

    identityMock.identityFrom.mockReturnValue({ telegramId: 12345n, language: 'en' });
    const regularRes = await app.inject({ method: 'GET', url: '/api/v1/profile/staff-access' });
    expect(regularRes.statusCode).toBe(200);
    expect(regularRes.json()).toEqual({ isBotAdmin: false, role: null });

    await app.close();
  });

  it('lets a root admin add another admin directly in the bot and supports one-time invite links', async () => {
    const { bot } = makeBot();
    const rootUser = { id: 111, first_name: 'Owner', username: 'owner' };
    const newSupportUser = { id: 666777, first_name: 'Dawit', username: 'dawit_dbu' };
    const thirdUser = { id: 999000, first_name: 'Intruder', username: 'intruder' };

    // 1. Root admin taps Add bot admin (sees 1-tap invite shortcuts) and submits numeric ID
    await bot.handleUpdate(cbUpdate(1, rootUser, 'admins:add') as never);
    const addPrompt = botCalls.filter((c) => c.method === 'sendMessage').at(-1)!;
    expect(JSON.stringify(addPrompt.payload.reply_markup)).toContain('admins:invite:admin');
    expect(JSON.stringify(addPrompt.payload.reply_markup)).toContain('admins:invite:moderator');
    await bot.handleUpdate(msgUpdate(2, rootUser, '444555') as never);
    const confirmMsg = botCalls.filter((c) => c.method === 'sendMessage').at(-1)!;
    expect(confirmMsg.payload.text).toContain('Confirm new bot admin');

    await bot.handleUpdate(cbUpdate(3, rootUser, 'admins:confirm:admin') as never);
    expect(store.botAdmins.admins).toHaveLength(1);
    expect(store.botAdmins.admins[0]).toMatchObject({ telegramId: '444555', role: 'admin', isActive: true });

    // 2. Added bot admin now sees Staff console on /admin
    await bot.handleUpdate(msgUpdate(4, { id: 444555, first_name: 'CoAdmin', username: 'lookup_user' }, '/admin') as never);
    const coAdminConsole = botCalls.filter((c) => c.method === 'sendMessage').at(-1)!;
    expect(coAdminConsole.payload.text).toContain('Staff console');

    // 3. Root admin creates a one-time invite link for a moderator
    await bot.handleUpdate(cbUpdate(5, rootUser, 'admins:invite:moderator') as never);
    const inviteMsg = botCalls.filter((c) => c.method === 'editMessageText').at(-1)!;
    const match = /https:\/\/t\.me\/dbusecretbot\?start=(adm_[A-Za-z0-9_-]+)/.exec(inviteMsg.payload.text);
    expect(match).not.toBeNull();
    const startPayload = match![1]!;

    // 4. Support user opens /start adm_... and is automatically added
    await bot.handleUpdate(msgUpdate(6, newSupportUser, `/start ${startPayload}`) as never);
    const added = store.botAdmins.admins.find((a) => a.telegramId === '666777');
    expect(added).toMatchObject({ telegramId: '666777', label: 'Dawit', username: 'dawit_dbu', role: 'moderator', isActive: true });

    // 5. Reusing the same invite link fails
    await bot.handleUpdate(msgUpdate(7, thirdUser, `/start ${startPayload}`) as never);
    expect(store.botAdmins.admins.find((a) => a.telegramId === '999000')).toBeUndefined();
    const rejectedMsg = botCalls.filter((c) => c.method === 'sendMessage' && c.payload.chat_id === 999000)[0]!;
    expect(rejectedMsg.payload.text).toContain('invalid or has expired');

    // 6. Pausing the admin revokes their /admin access
    await bot.handleUpdate(cbUpdate(8, rootUser, 'admins:toggle:666777') as never);
    expect(store.botAdmins.admins.find((a) => a.telegramId === '666777')?.isActive).toBe(false);
    await bot.handleUpdate(msgUpdate(9, newSupportUser, '/admin') as never);
    const deniedReply = botCalls.filter((c) => c.method === 'sendMessage' && c.payload.chat_id === 666777).at(-1)!;
    expect(deniedReply.payload.text).toContain('/start');
  });

  it('allows creating staff accounts with an 8+ char password and resetting teammate passwords', async () => {
    const app = Fastify();
    await app.register(staffRoutes, { prefix: '/api/v1/staff' });

    const tooShort = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/admins',
      payload: { username: 'newmod', password: 'short', role: 'moderator' },
    });
    expect(tooShort.statusCode).toBe(400);

    prismaMock.admin.findUnique.mockResolvedValueOnce(null);
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/admins',
      payload: { username: 'newmod', password: 'Pass1234', role: 'moderator' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ username: 'newmod', role: 'moderator', isActive: true });

    prismaMock.admin.findUnique.mockResolvedValueOnce({ id: 'staff-new', role: 'moderator', isActive: true });
    const reset = await app.inject({
      method: 'PATCH',
      url: '/api/v1/staff/admins/staff-new',
      payload: { password: 'NewPass99' },
    });
    expect(reset.statusCode).toBe(200);
    expect(prismaMock.tx.auditLog.create).toHaveBeenCalledWith({
      data: { adminId: 'admin-super', action: 'reset_admin_password', entity: 'admin', entityId: 'staff-new' },
    });

    await app.close();
  });

  it('approves and rejects confessions directly from Telegram alert buttons without opening a website', async () => {
    const onConfessionDecision = vi.fn();
    const bot = createBot('123456:TEST_token', { storage: memoryStorage<any>(), onConfessionDecision });
    bot.botInfo = { id: 9001, is_bot: true, first_name: 'DBU Secret', username: 'dbusecretbot' } as never;

    const CONF_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
    const rootUser = { id: 111, first_name: 'Owner', username: 'owner' };

    prismaMock.confession.findUnique.mockResolvedValueOnce({
      id: CONF_ID,
      status: 'pending',
      confessionNumber: null,
      content: 'Awaiting approval from Telegram.',
      authorId: 'user-1',
      category: { nameEn: 'School', nameAm: 'ትምህርት' },
      author: { telegramId: 777111n, language: 'en' },
    });

    await bot.handleUpdate(cbUpdate(20, rootUser, `mod:pub:${CONF_ID}`) as never);

    expect(prismaMock.tx.confession.update).toHaveBeenCalledWith({
      where: { id: CONF_ID },
      data: { status: 'published', confessionNumber: 42, rejectionReason: null },
    });
    expect(onConfessionDecision).toHaveBeenCalledWith(expect.objectContaining({
      confessionId: CONF_ID,
      action: 'publish',
      number: 42,
    }));
    const ackCall = botCalls.filter((c) => c.method === 'answerCallbackQuery').at(-1)!;
    expect(ackCall.payload.text).toContain('#42');
    const markupEdit = botCalls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)!;
    expect(markupEdit.payload.reply_markup.inline_keyboard[0][0].text).toContain('#42');

    // Now test inline Reject -> choose Spam reason
    const CONF_2 = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
    await bot.handleUpdate(cbUpdate(21, rootUser, `mod:rej:${CONF_2}`) as never);
    const reasonPicker = botCalls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)!;
    expect(JSON.stringify(reasonPicker.payload.reply_markup)).toContain(`mod:rejr:${CONF_2}:2`);

    prismaMock.confession.findUnique.mockResolvedValueOnce({
      id: CONF_2,
      status: 'pending',
      confessionNumber: null,
      content: 'Buy cheap shoes now',
      category: null,
      author: { telegramId: 888222n, language: 'en' },
    });
    await bot.handleUpdate(cbUpdate(22, rootUser, `mod:rejr:${CONF_2}:2`) as never);
    expect(prismaMock.confession.update).toHaveBeenCalledWith({
      where: { id: CONF_2 },
      data: { status: 'rejected', rejectionReason: 'Spam or advertising' },
    });
    expect(onConfessionDecision).toHaveBeenCalledWith(expect.objectContaining({
      confessionId: CONF_2,
      action: 'reject',
      reason: 'Spam or advertising',
    }));
  });

  it('sends a test alert to a configured bot admin via POST /staff/bot-admins/:telegramId/test-alert', async () => {
    store.botAdmins = {
      admins: [{
        telegramId: '555666',
        label: 'Selam',
        username: 'selam_mod',
        role: 'moderator',
        isActive: true,
        alerts: { confessions: true, reports: true, commentMedia: true },
        addedBy: 'owner',
        addedAt: '2026-12-07T00:00:00Z',
      }],
    };
    const app = Fastify();
    await app.register(staffRoutes, { prefix: '/api/v1/staff' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/staff/bot-admins/555666/test-alert',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ delivered: true });
    expect(fetchCalls.some((c) => c.url.endsWith('/sendMessage') && c.body.chat_id === '555666')).toBe(true);

    await app.close();
  });

  it('keeps the bot owner hidden across staff endpoints, user moderation, and Telegram bot UI', async () => {
    store.envAdminIds = ['111'];
    store.botAdmins = {
      admins: [{
        telegramId: '222',
        label: 'Co Admin',
        username: 'co_admin',
        role: 'admin',
        isActive: true,
        alerts: { confessions: true, reports: true, commentMedia: true },
        addedBy: 'Bot System',
        addedAt: '2026-12-07T00:00:00Z',
      }],
    };
    const app = Fastify();
    await app.register(staffRoutes, { prefix: '/api/v1/staff' });

    authMock.activeAdmin.mockResolvedValue({ id: 'admin-2', username: 'co_admin', role: 'admin' });
    const listRes = await app.inject({ method: 'GET', url: '/api/v1/staff/bot-admins' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().rootIds).toEqual([]);
    expect(JSON.stringify(listRes.json())).not.toContain('111');

    // Non-super-admin cannot inspect, DM, or ban a bot owner user account
    prismaMock.user.findUnique.mockResolvedValue({ id: 'owner-user', telegramId: 111n, language: 'en', isBanned: false });
    expect((await app.inject({ method: 'POST', url: '/api/v1/staff/users/owner-user/telegram' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/v1/staff/users/owner-user/message', payload: { text: 'Hi' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/v1/staff/users/owner-user/ban', payload: { banned: true } })).statusCode).toBe(404);

    await app.close();

    // Telegram bot hides root owner IDs from bot admins list and blocks non-root mod:usr/mod:ban on owner
    const bot = createBot({ storage: memoryStorage() });
    const coAdminUser = { id: 222, first_name: 'Co Admin', username: 'co_admin' };
    await bot.handleUpdate(cbUpdate(30, coAdminUser, 'admins:list') as never);
    const listText = String(botCalls.filter((c) => c.method === 'editMessageText').at(-1)?.payload.text ?? '');
    expect(listText).not.toContain('111');
    expect(listText).not.toContain('Root admins');

    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: 'owner-user',
      alias: 'Quiet Cedar',
      telegramId: 111n,
      telegramUsername: 'real_owner',
      telegramFirstName: 'Owner',
      telegramLastName: 'User',
      language: 'en',
      isBanned: false,
      createdAt: new Date('2026-12-01T00:00:00Z'),
      _count: { confessions: 1, comments: 0 },
    });
    await bot.handleUpdate(cbUpdate(31, coAdminUser, 'mod:usr:11111111-1111-4111-8111-111111111111') as never);
    const ackCall = botCalls.filter((c) => c.method === 'answerCallbackQuery').at(-1)!;
    expect(ackCall.payload.text).toBe('Account details unavailable.');
    expect(botCalls.filter((c) => c.method === 'sendMessage').some((c) => String(c.payload.text).includes('real_owner'))).toBe(false);

    // Non-root admin trying to add bot owner ID gets a generic rejection without revealing Root Admin status
    await bot.handleUpdate(cbUpdate(32, coAdminUser, 'admins:add') as never);
    await bot.handleUpdate(msgUpdate(33, coAdminUser, '111') as never);
    const addOwnerReply = String(botCalls.filter((c) => c.method === 'sendMessage').at(-1)?.payload.text ?? '');
    expect(addOwnerReply).not.toContain('Root Admin');
    expect(addOwnerReply).not.toContain('server environment');
    expect(addOwnerReply).not.toContain('111');
    expect(addOwnerReply).toContain('cannot be added as a bot admin');

    // Non-root staff cannot inspect owner replies via mod:rep or see Author's account button in mod:q
    prismaMock.user.findUnique.mockResolvedValueOnce({ telegramId: 111n });
    await bot.handleUpdate(cbUpdate(34, coAdminUser, 'mod:rep:11111111-1111-4111-8111-111111111111') as never);
    const repReply = String(botCalls.filter((c) => c.method === 'sendMessage').at(-1)?.payload.text ?? '');
    expect(repReply).toContain('No visible replies from this user.');

    prismaMock.confession.findMany.mockResolvedValueOnce([{
      id: '22222222-2222-4222-8222-222222222222',
      content: 'Owner confession waiting review',
      language: 'en',
      status: 'pending',
      createdAt: new Date(),
      authorId: 'owner-user',
      author: { telegramId: 111n },
      category: { nameEn: 'Life' },
    }]);
    await bot.handleUpdate(cbUpdate(35, coAdminUser, 'mod:q') as never);
    const queueReply = botCalls.filter((c) => c.method === 'sendMessage').at(-1)!;
    expect(JSON.stringify(queueReply.payload.reply_markup)).not.toContain('mod:usr:');
  });
});
