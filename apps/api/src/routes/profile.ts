import { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import { prisma } from '@dbu/database';
import { anonymousUsernameSchema } from '@dbu/validation';
import { env } from '../env.js';
import { telegramProfileData, verifyInitData } from '../telegramAuth.js';
import { ensureUsername, updateUsername, UsernameTakenError } from '../userAliases.js';
import { noReactions, reactionsReceived } from '../reactionStats.js';

function errorShape(code: string, message: string) {
  return { error: { code, message, requestId: 'n/a' } };
}

function identityFrom(req: FastifyRequest) {
  const telegram = req.headers['x-telegram-init-data'];
  if (typeof telegram === 'string') {
    const identity = verifyInitData(telegram, env.TELEGRAM_BOT_TOKEN);
    if (identity) return identity;
  }
  const anonymous = req.headers['x-anonymous-id'];
  if (typeof anonymous !== 'string' || !anonymous.trim()) return null;
  const hash = createHash('sha256').update(anonymous.trim()).digest('hex').slice(0, 15);
  return { telegramId: -BigInt(`0x${hash}`), language: 'en', isTelegram: false };
}

export const profileRoutes: FastifyPluginAsync = async (app) => {
  app.get('/alias', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true },
    });
    return { alias: await ensureUsername(user.id) };
  });

  /* How many reactions the caller's own published confessions have received. Only ever their own. */
  app.get('/reactions', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const user = await prisma.user.findUnique({ where: { telegramId: identity.telegramId }, select: { id: true } });
    if (!user) return noReactions();
    return (await reactionsReceived([user.id])).get(user.id) ?? noReactions();
  });

  app.put('/alias', async (req, reply) => {
    const identity = identityFrom(req);
    if (!identity) return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    const parsed = anonymousUsernameSchema.safeParse((req.body as { alias?: unknown } | null)?.alias);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Choose a valid username.'));
    }

    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true },
    });
    try {
      await updateUsername(user.id, parsed.data);
    } catch (error) {
      if (error instanceof UsernameTakenError || (error && typeof error === 'object' && 'code' in error && error.code === 'P2002')) {
        return reply.status(409).send(errorShape('username_taken', 'That username is already in use. Choose another.'));
      }
      throw error;
    }
    return { alias: parsed.data };
  });
};
