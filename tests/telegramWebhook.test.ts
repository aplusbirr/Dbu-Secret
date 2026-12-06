import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  env: { TELEGRAM_WEBHOOK_SECRET: 'webhook-secret', TELEGRAM_BOT_TOKEN: 'test-token' },
  bot: { handleUpdate: vi.fn(async () => undefined), telegram: { name: 'the bot’s Telegram client' } },
  createBot: vi.fn(),
  syncBotMenu: vi.fn(async () => undefined),
  inBackground: vi.fn(),
}));

vi.mock('../apps/api/src/env.js', () => ({ env: state.env }));
vi.mock('@dbu/bot', () => ({
  createBot: state.createBot,
  databaseStorage: vi.fn(() => ({})),
  syncBotMenu: state.syncBotMenu,
}));
vi.mock('../apps/api/src/background.js', () => ({ inBackground: state.inBackground }));
vi.mock('../apps/api/src/notify.js', () => ({ notifyAdminsNewSubmission: vi.fn() }));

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
