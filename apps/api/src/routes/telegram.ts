import { createHash, timingSafeEqual } from 'node:crypto';
import { FastifyPluginAsync } from 'fastify';
import { prisma } from '@dbu/database';
import { env } from '../env.js';
import { createBot, databaseStorage, syncBotMenu } from '@dbu/bot';
import { inBackground } from '../background.js';
import { notifyAdminsNewSubmission, notifyNewConfessionToUsers, notifyPublished, notifyRejected, notifyRevision } from '../notify.js';
import { notifyCommentActivity } from '../commentNotices.js';
import { removeCommentMedia } from '../commentMedia.js';

let botInstance: ReturnType<typeof createBot> | null = null;

function getBot() {
  if (!botInstance && env.TELEGRAM_BOT_TOKEN) {
    botInstance = createBot(env.TELEGRAM_BOT_TOKEN, {
      // Each update may reach a different server, so drafts, replies and Submit taps are kept in the database.
      storage: databaseStorage(),
      // The confession is already published. Subscribers hear about it, and admins get the full alert
      // (attachment, every detail, console buttons), without delaying Telegram's response.
      onConfessionPublished: (confession) => {
        inBackground(notifyNewConfessionToUsers(confession));
        inBackground(notifyAdminsNewSubmission({ confessionId: confession.confessionId, source: 'bot' }));
      },
      // Auto-post is off: the confession waits in the queue, so only the admins hear about it, with Approve and Reject.
      onConfessionSubmitted: (confessionId) => {
        inBackground(notifyAdminsNewSubmission({ confessionId, source: 'bot' }));
      },
      // Admin tapped Approve / Reject / Revise directly on a Telegram alert.
      onConfessionDecision: (decision) => {
        if (decision.action === 'publish') {
          if (decision.authorTelegramId && decision.authorTelegramId > 0n && decision.number) {
            inBackground(notifyPublished({
              telegramId: decision.authorTelegramId,
              language: decision.authorLanguage,
              number: decision.number,
            }));
          }
          if (decision.number) {
            inBackground(notifyNewConfessionToUsers({
              confessionId: decision.confessionId,
              number: decision.number,
              content: decision.content,
              categoryEn: decision.categoryEn,
              categoryAm: decision.categoryAm,
              authorTelegramId: decision.authorTelegramId,
            }));
          }
          return;
        }
        if (decision.action === 'reject' && decision.authorTelegramId && decision.authorTelegramId > 0n) {
          inBackground(notifyRejected({
            telegramId: decision.authorTelegramId,
            language: decision.authorLanguage,
            number: decision.number,
            reason: decision.reason ?? null,
          }));
          return;
        }
        if (decision.action === 'revise' && decision.authorTelegramId && decision.authorTelegramId > 0n) {
          inBackground(notifyRevision({
            telegramId: decision.authorTelegramId,
            language: decision.authorLanguage,
            number: decision.number,
            note: decision.reason ?? null,
          }));
        }
      },
      // A comment made in the bot chat tells the confessor, or the writer of the comment it answers.
      onCommentPosted: (commentId) => {
        inBackground(notifyCommentActivity(commentId));
      },
      onRemoveCommentMedia: async (commentId) => {
        const existing = await prisma.comment.findUnique({ where: { id: commentId }, select: { id: true, status: true } });
        if (!existing) return 'not_found';
        if (existing.status === 'removed') return 'already_removed';
        await prisma.$transaction(async (tx) => {
          await tx.comment.update({ where: { id: commentId }, data: { status: 'removed' } });
          await tx.auditLog.create({
            data: {
              action: 'remove_comment_from_telegram',
              entity: 'comment',
              entityId: commentId,
            },
          });
        });
        await removeCommentMedia(commentId).catch(() => undefined);
        return 'removed';
      },
    });
    // Each server that starts the bot refreshes its command list, so Telegram's menu always matches
    // the code that is live (a bot run on a computer does this at launch). It runs after Telegram has its answer.
    inBackground(syncBotMenu(botInstance.telegram));
  }
  return botInstance;
}

/** Compares in constant time, so response timing says nothing about the secret. */
function sameSecret(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

export const telegramRoutes: FastifyPluginAsync = async (app) => {
  app.post('/webhook', async (req, reply) => {
    if (!env.TELEGRAM_WEBHOOK_SECRET || !env.TELEGRAM_BOT_TOKEN) {
      return void reply.status(503).send({ error: { code: 'webhook_not_configured', message: 'Telegram webhook is not configured.', requestId: 'n/a' } });
    }
    const secret = req.headers['x-telegram-bot-api-secret-token'];
    if (!sameSecret(secret, env.TELEGRAM_WEBHOOK_SECRET)) {
      return void reply.status(401).send({ error: { code: 'unauthorized', message: 'Bad secret', requestId: 'n/a' } });
    }
    const bot = getBot();
    if (bot && req.body && typeof req.body === 'object') {
      await bot.handleUpdate(req.body as never);
    }
    return { ok: true };
  });
};
