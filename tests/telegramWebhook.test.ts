import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  env: { TELEGRAM_WEBHOOK_SECRET: 'webhook-secret', TELEGRAM_BOT_TOKEN: 'test-token' },
  bot: { handleUpdate: vi.fn(async () => undefined) },
  createBot: vi.fn(),
}));

vi.mock('../apps/api/src/env.js', () => ({ env: state.env }));
vi.mock('@dbu/bot', () => ({
  createBot: state.createBot,
  databaseStorage: vi.fn(() => ({})),
}));
vi.mock('../apps/api/src/background.js', () => ({ inBackground: vi.fn() }));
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
