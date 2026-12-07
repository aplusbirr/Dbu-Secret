import { prisma } from '@dbu/database';
import { notifyComment, notifyCommentReply } from './notify.js';

/** At most one "replied to your comment" message per comment in this window. */
const REPLY_NOTICE_WINDOW_MS = 10 * 60_000;

/**
 * Telegram messages that follow a new comment, from the Mini App or the bot:
 * - a comment written from a browser identity (a free, random device id) messages nobody;
 * - a reply tells the writer of the comment it answers, unless they wrote the reply themselves,
 *   or another reply to that comment reached them in the 10 minutes before this one;
 * - a top-level comment tells the confessor, unless they wrote it. A reply never does, so a reply to
 *   the confessor's own comment brings them one message, not two.
 * Only Telegram accounts (positive ids) are messaged.
 */
function mediaLabel(kind: string | null | undefined, language: string | null | undefined): string {
  const am = language === 'am';
  if (kind === 'photo') return am ? '📷 ፎቶ' : '📷 Photo';
  if (kind === 'voice') return am ? '🎤 የድምጽ መልእክት' : '🎤 Voice note';
  return '';
}

export async function notifyCommentActivity(commentId: string): Promise<void> {
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    select: {
      id: true,
      content: true,
      mediaKind: true,
      createdAt: true,
      replyToId: true,
      author: { select: { id: true, telegramId: true } },
      replyTo: { select: { id: true, author: { select: { id: true, telegramId: true, language: true } } } },
      confession: {
        select: { confessionNumber: true, author: { select: { id: true, telegramId: true, language: true } } },
      },
    },
  });
  const writer = comment?.author;
  if (!comment || !writer || writer.telegramId <= 0n) return;

  if (comment.replyToId) {
    const answered = comment.replyTo?.author;
    if (!answered || answered.id === writer.id || answered.telegramId <= 0n) return;
    // Replies from other Telegram accounts in the 10 minutes before this one already brought a message.
    const recent = await prisma.comment.count({
      where: {
        replyToId: comment.replyToId,
        authorId: { not: answered.id },
        author: { telegramId: { gt: 0n } },
        createdAt: { gte: new Date(comment.createdAt.getTime() - REPLY_NOTICE_WINDOW_MS), lt: comment.createdAt },
      },
    });
    if (recent > 0) return;
    const body = comment.content.trim() || mediaLabel(comment.mediaKind, answered.language);
    await notifyCommentReply({
      telegramId: answered.telegramId,
      language: answered.language,
      number: comment.confession.confessionNumber,
      body,
      replyId: comment.id,
    });
    return;
  }

  const confessor = comment.confession.author;
  if (!confessor || confessor.id === writer.id || confessor.telegramId <= 0n) return;
  const body = comment.content.trim() || mediaLabel(comment.mediaKind, confessor.language);
  await notifyComment({
    telegramId: confessor.telegramId,
    language: confessor.language,
    number: comment.confession.confessionNumber,
    body,
  });
}
