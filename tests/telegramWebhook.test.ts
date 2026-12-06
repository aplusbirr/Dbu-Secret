import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  env: { TELEGRAM_WEBHOOK_SECRET: 'webhook-secret', TELEGRAM_BOT_TOKEN: 'test-token' },
  bot: { handleUpdate: vi.fn(async () => undefined), telegram: { name: 'the bot’s Telegram client' } },
  createBot: vi.fn(),
  syncBotMenu: vi.fn(async () => undefined),
  inBackground: vi.fn(),
  notifyNewConfessionToUsers: vi.fn(async () => undefined),
  notifyAdminsNewSubmission: vi.fn(async () => undefined),
  notifyCommentActivity: vi.fn(async () => undefined),
}));

vi.mock('../apps/api/src/env.js', () => ({ env: state.env }));
vi.mock('@dbu/bot', () => ({
  createBot: state.createBot,
  databaseStorage: vi.fn(() => ({})),
  syncBotMenu: state.syncBotMenu,
}));
vi.mock('../apps/api/src/background.js', () => ({ inBackground: state.inBackground }));
vi.mock('../apps/api/src/commentNotices.js', () => ({ notifyCommentActivity: state.notifyCommentActivity }));
vi.mock('../apps/api/src/notify.js', () => ({
  notifyNewConfessionToUsers: state.notifyNewConfessionToUsers,
  notifyAdminsNewSubmission: state.notifyAdminsNewSubmission,
}));

import { telegramRoutes } from '../apps/api/src/routes/telegram';

let app: FastifyInstance;

beforeEach(async () => {
  state.env.TELEGRAM_WEBHOOK_SECRET = 'webhook-secret';
  state.env.TELEGRAM_BOT_TOKEN = 'test-token';
  state.bot.handleUpdate.mockReset();
  state.createBot.mockReset().mockReturnValue(state.bot);
  app = Fastify();
  await app.register(telegramRoutes, { prefix: '/api/v1/telegram' });
});

afterEach(async () => {
  await app.close();
});

describe('Telegram webhook authentication', () => {
  it('refuses webhook traffic when no secret is configured', async () => {
    state.env.TELEGRAM_WEBHOOK_SECRET = '';

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/telegram/webhook',
      payload: { update_id: 1 },
    });

    expect(response.statusCode).toBe(503);
    expect(state.bot.handleUpdate).not.toHaveBeenCalled();
  });

  it('rejects a missing or incorrect Telegram secret', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'wrong-secret' },
      payload: { update_id: 1 },
    });

    expect(response.statusCode).toBe(401);
    expect(state.bot.handleUpdate).not.toHaveBeenCalled();
  });

  it('passes updates to the bot only with the configured secret', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'webhook-secret' },
      payload: { update_id: 1 },
    });

    expect(response.statusCode).toBe(200);
    expect(state.bot.handleUpdate).toHaveBeenCalledWith({ update_id: 1 });
  });
});

describe('the bot on Vercel', () => {
  it('announces bot submissions to subscribers without delaying the webhook', async () => {
    vi.resetModules();
    const published = {
      confessionId: 'confession-1',
      number: 42,
      content: 'A new confession',
      categoryEn: 'Campus',
      categoryAm: 'ካምፓስ',
      authorTelegramId: 123n,
    };
    const announcement = Promise.resolve();
    state.notifyNewConfessionToUsers.mockReturnValue(announcement);
    state.createBot.mockClear();
    state.inBackground.mockClear();
    const { telegramRoutes: freshRoutes } = await import('../apps/api/src/routes/telegram');
    const server = Fastify();
    await server.register(freshRoutes, { prefix: '/api/v1/telegram' });

    await server.inject({
      method: 'POST',
      url: '/api/v1/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'webhook-secret' },
      payload: { update_id: 1 },
    });

    const options = state.createBot.mock.calls[0]?.[1] as {
      onConfessionPublished: (input: typeof published) => void;
    };
    options.onConfessionPublished(published);

    expect(state.notifyNewConfessionToUsers).toHaveBeenCalledWith(published);
    expect(state.inBackground).toHaveBeenCalledWith(announcement);
    // Admins get the full alert for every post made in the bot chat, too.
    expect(state.notifyAdminsNewSubmission).toHaveBeenCalledWith({ confessionId: 'confession-1', source: 'bot' });
    const adminAlert = state.notifyAdminsNewSubmission.mock.results[0]?.value;
    expect(state.inBackground.mock.calls.some(([work]) => work === adminAlert)).toBe(true);
    await server.close();
  });

  it('alerts admins about a confession the bot holds for review', async () => {
    vi.resetModules();
    state.createBot.mockClear();
    state.inBackground.mockClear();
    state.notifyAdminsNewSubmission.mockClear();
    const { telegramRoutes: freshRoutes } = await import('../apps/api/src/routes/telegram');
    const server = Fastify();
    await server.register(freshRoutes, { prefix: '/api/v1/telegram' });

    await server.inject({
      method: 'POST',
      url: '/api/v1/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'webhook-secret' },
      payload: { update_id: 1 },
    });

    const options = state.createBot.mock.calls[0]?.[1] as { onConfessionSubmitted?: (confessionId: string) => void };
    expect(options.onConfessionSubmitted).toBeTypeOf('function');
    options.onConfessionSubmitted?.('c-9');

    expect(state.notifyAdminsNewSubmission).toHaveBeenCalledWith({ confessionId: 'c-9', source: 'bot' });
    const adminAlert = state.notifyAdminsNewSubmission.mock.results[0]?.value;
    expect(state.inBackground.mock.calls.some(([work]) => work === adminAlert)).toBe(true);
    await server.close();
  });

  it('hands each comment made in the bot chat to the comment notices, without delaying the webhook', async () => {
    vi.resetModules();
    state.createBot.mockClear();
    state.inBackground.mockClear();
    state.notifyCommentActivity.mockClear();
    const { telegramRoutes: freshRoutes } = await import('../apps/api/src/routes/telegram');
    const server = Fastify();
    await server.register(freshRoutes, { prefix: '/api/v1/telegram' });

    await server.inject({
      method: 'POST',
      url: '/api/v1/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'webhook-secret' },
      payload: { update_id: 1 },
    });

    const options = state.createBot.mock.calls[0]?.[1] as { onCommentPosted?: (commentId: string) => void };
    expect(options.onCommentPosted).toBeTypeOf('function');
    options.onCommentPosted?.('comment-7');

    expect(state.notifyCommentActivity).toHaveBeenCalledWith('comment-7');
    const notice = state.notifyCommentActivity.mock.results[0]?.value;
    expect(state.inBackground.mock.calls.some(([work]) => work === notice)).toBe(true);
    await server.close();
  });

  it('refreshes the command list once when a server starts the bot, after Telegram has its answer', async () => {
    // A fresh copy of the route, as on a server that has not started the bot yet.
    vi.resetModules();
    state.syncBotMenu.mockClear();
    state.inBackground.mockClear();
    const { telegramRoutes: freshRoutes } = await import('../apps/api/src/routes/telegram');
    const server = Fastify();
    await server.register(freshRoutes, { prefix: '/api/v1/telegram' });
    const update = (id: number) => server.inject({
      method: 'POST',
      url: '/api/v1/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'webhook-secret' },
      payload: { update_id: id },
    });

    await update(1);
    await update(2);

    expect(state.syncBotMenu).toHaveBeenCalledTimes(1);
    expect(state.syncBotMenu).toHaveBeenCalledWith(state.bot.telegram);
    // Handed to the background helper, so Vercel keeps the function running until it is done.
    expect(state.inBackground).toHaveBeenCalledTimes(1);
    expect(state.inBackground).toHaveBeenCalledWith(state.syncBotMenu.mock.results[0]!.value);
    await server.close();
  });
});
