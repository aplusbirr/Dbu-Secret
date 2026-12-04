import { FastifyPluginAsync } from 'fastify';
import { env } from '../env.js';
import { createBot } from '@dbu/bot';

let botInstance: ReturnType<typeof createBot> | null = null;

function getBot() {
  if (!botInstance && env.TELEGRAM_BOT_TOKEN) {
    botInstance = createBot(env.TELEGRAM_BOT_TOKEN);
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
