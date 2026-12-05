import { FastifyPluginAsync } from 'fastify';
import { env } from '../env.js';
import { createBot, databaseStorage } from '@dbu/bot';

let botInstance: ReturnType<typeof createBot> | null = null;

function getBot() {
  if (!botInstance && env.TELEGRAM_BOT_TOKEN) {
    // Each update may reach a different server, so drafts, replies and Submit taps are kept in the database.
    botInstance = createBot(env.TELEGRAM_BOT_TOKEN, { storage: databaseStorage() });
  }
  return botInstance;
}

export const telegramRoutes: FastifyPluginAsync = async (app) => {
  app.post('/webhook', async (req, reply) => {
    const secret = req.headers['x-telegram-bot-api-secret-token'];
    if (env.TELEGRAM_WEBHOOK_SECRET && secret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return void reply.status(401).send({ error: { code: 'unauthorized', message: 'Bad secret', requestId: 'n/a' } });
    }
    const bot = getBot();
    if (bot && req.body && typeof req.body === 'object') {
      await bot.handleUpdate(req.body as never);
    }
    return { ok: true };
  });
};
