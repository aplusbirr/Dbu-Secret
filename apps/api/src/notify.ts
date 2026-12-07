import { env } from './env.js';
import { prisma } from '@dbu/database';
import { alertAdminsNewConfession, type AlertSource } from './adminAlerts.js';
import { botAlertRecipients } from './botAdmins.js';
import { miniAppCommentUrl, miniAppPostUrl, miniAppUrl } from './miniApp.js';
import { broadcastPublishedConfession, type PublishedConfession } from './publishedBroadcast.js';

type Lang = 'en' | 'am';

const BOT_API = 'https://api.telegram.org';

function lang(value: string | null | undefined): Lang {
  return value === 'am' ? 'am' : 'en';
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function preview(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function tag(number: number | null | undefined): string {
  return number ? `#${number}` : 'your confession';
}

/**
 * Delivers one bot DM. Notifications are best effort: a blocked bot, a deleted
 * account or a Telegram outage must never break the request that triggered it.
 */
async function deliver(
  telegramId: bigint | string | null | undefined,
  html: string,
  button?: { label: string; url: string; webApp?: boolean },
  callbackButton?: { label: string; data: string },
): Promise<boolean> {
  if (!env.TELEGRAM_BOT_TOKEN || telegramId === null || telegramId === undefined) return false;
  const payload: Record<string, unknown> = {
    chat_id: String(telegramId),
    text: html,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  const buttons = [
    ...(button
      ? [{
          text: button.label,
          ...(button.webApp ? { web_app: { url: button.url } } : { url: button.url }),
        }]
      : []),
    ...(callbackButton ? [{ text: callbackButton.label, callback_data: callbackButton.data }] : []),
  ];
  if (buttons.length > 0) payload.reply_markup = { inline_keyboard: [buttons] };

  try {
    const response = await fetch(`${BOT_API}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.warn(`[notify] Telegram refused a DM to ${String(telegramId)} (${response.status}): ${detail.slice(0, 200)}`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(`[notify] Could not deliver a DM to ${String(telegramId)}: ${(error as Error).message}`);
    return false;
  }
}

export async function notifyReceived(input: {
  telegramId: bigint;
  language: string | null;
}): Promise<boolean> {
  // Sent while Auto-post is off: the confession waits in the queue until an admin decides.
  const text =
    lang(input.language) === 'am'
      ? '✅ <b>ማቅረቢያዎ ደርሶናል</b>\n\nምስጢርዎ ለግምገማ ወደ ሰልፉ ተጨምሯል። ከመታተሙ በፊት ቡድናችን ይገመግመዋል። ውሳኔ ሲደረግ በዚህ ቦት እናሳውቅዎታለን።\n\nየቴሌግራም የመገለጫ መረጃዎ በይፋ አይታይም።'
      : '✅ <b>Submission received</b>\n\nYour confession has been added to the moderation queue and will be reviewed before publication. We’ll message you here when a decision is made.\n\nYour Telegram profile details are not shown publicly.';
  return deliver(input.telegramId, text);
}

export async function notifyComment(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
  body: string;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const quote = `<i>“${escapeHtml(preview(input.body))}”</i>`;
  const text = isAm
    ? `💬 <b>አዲስ አስተያየት</b>\n\nበምስጢርዎ ${tag(input.number)} ላይ አዲስ አስተያየት ተጽፏል፦\n\n${quote}\n\nሙሉውን ውይይት ለማንበብ ሚኒ አፑን ይክፈቱ።`
    : `💬 <b>New comment</b>\n\nA comment has been added to your confession ${tag(input.number)}:\n\n${quote}\n\nOpen the Mini App to view the full discussion.`;
  return deliver(input.telegramId, text, {
    label: isAm ? '💬 ውይይቱን ይክፈቱ' : '💬 Open discussion',
    url: miniAppPostUrl(input.number),
    webApp: true,
  });
}

/**
 * Tells the writer of a comment that someone answered it. **View reply** opens the post with its
 * comments, scrolled to the reply; **💬 Reply** answers that reply from Telegram, in the same thread.
 */
export async function notifyCommentReply(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
  body: string;
  replyId: string;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const quote = `<i>“${escapeHtml(preview(input.body))}”</i>`;
  const text = isAm
    ? `💬 <b>ለአስተያየትዎ አዲስ ምላሽ</b>\n\nበምስጢር ${tag(input.number)} ላይ ለጻፉት አስተያየት ምላሽ ተሰጥቷል፦\n\n${quote}`
    : `💬 <b>New reply to your comment</b>\n\nSomeone replied to your comment on confession ${tag(input.number)}:\n\n${quote}`;
  return deliver(
    input.telegramId,
    text,
    { label: isAm ? '👀 ምላሹን ይመልከቱ' : '👀 View reply', url: miniAppCommentUrl(input.number, input.replyId), webApp: true },
    // Telegram allows 64 bytes of button data, so the button carries only the reply's id.
    { label: isAm ? '💬 መልስ ይስጡ' : '💬 Reply', data: `rc:${input.replyId}` },
  );
}

export async function notifyCommentPosted(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const text = isAm
    ? `✅ በ ${tag(input.number)} ምስጢር ላይ የጻፉት አስተያየት ታትሟል።`
    : `✅ Your comment on confession ${tag(input.number)} has been posted.`;
  return deliver(input.telegramId, text, {
    label: isAm ? '💬 ውይይቱን ይክፈቱ' : '💬 Open discussion',
    url: miniAppPostUrl(input.number),
    webApp: true,
  });
}

export async function notifyPublished(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const text = isAm
    ? `✅ <b>ምስጢርዎ ታትሟል</b>\n\n${tag(input.number)} አሁን በዜናው ውስጥ ይገኛል።\n\nለማህበረሰቡ አስተዋጽኦ ስላደረጉ እናመሰግናለን። የቴሌግራም የመገለጫ መረጃዎ በይፋ አይታይም።`
    : `✅ <b>Your confession has been published</b>\n\n${tag(input.number)} is now available in the feed.\n\nThank you for contributing to the community. Your Telegram profile details are not shown publicly.`;
  return deliver(input.telegramId, text, {
    label: isAm ? 'ምስጢሩን ይመልከቱ' : 'View the confession',
    url: miniAppPostUrl(input.number),
    webApp: true,
  });
}

/** Every student but the author hears about a newly published confession; publishedBroadcast.ts sends it. */
export async function notifyNewConfessionToUsers(input: PublishedConfession): Promise<void> {
  await broadcastPublishedConfession(input);
}

export async function broadcastToUsers(input: {
  title: string;
  message: string;
  audience: 'all' | 'en' | 'am';
  cursor: string | null;
}): Promise<{ targeted: number; processed: number; sent: number; failed: number; nextCursor: string | null; done: boolean }> {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error('Telegram bot is not configured.');

  const where = {
    telegramId: { gt: 0n },
    ...(input.audience === 'all' ? {} : { language: input.audience }),
    ...(input.cursor ? { id: { gt: input.cursor } } : {}),
  };
  const targeted = await prisma.user.count({
    where: {
      telegramId: { gt: 0n },
      ...(input.audience === 'all' ? {} : { language: input.audience }),
    },
  });
  const users = await prisma.user.findMany({
    where,
    select: { id: true, telegramId: true },
    orderBy: { id: 'asc' },
    take: 20,
  });
  const text = `<b>${escapeHtml(input.title.trim())}</b>\n\n${escapeHtml(input.message.trim())}`;
  const results = await Promise.all(
    users.map((user) =>
      deliver(user.telegramId, text, {
        label: '✨ Open DBU Secret',
        url: miniAppUrl(),
        webApp: true,
      }),
    ),
  );
  const sent = results.filter(Boolean).length;
  const done = users.length < 20;
  if (!done) await new Promise((resolve) => setTimeout(resolve, 1000));

  return {
    targeted,
    processed: users.length,
    sent,
    failed: users.length - sent,
    nextCursor: users.at(-1)?.id ?? input.cursor,
    done,
  };
}

/* The staff console sends a reason's id; the student reads these words. The same labels as the console's. */
const REJECT_REASON_LABELS: Record<string, { en: string; am: string }> = {
  identifies: { en: 'Identifies someone', am: 'ማንነት ይገልጻል' },
  harmful: { en: 'Harmful or abusive', am: 'ጎጂ ወይም ስድብ' },
  spam: { en: 'Spam or advertising', am: 'ስፓም ወይም ማስታወቂያ' },
  offtopic: { en: 'Off-topic', am: 'ከርዕስ ውጪ' },
  duplicate: { en: 'Duplicate submission', am: 'ተደጋጋሚ ልጥፍ' },
};

export async function notifyRejected(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
  reason: string | null;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const label = input.reason ? REJECT_REASON_LABELS[input.reason]?.[isAm ? 'am' : 'en'] ?? input.reason : null;
  const reason = label ? escapeHtml(preview(label, 220)) : null;
  const reasonEn = reason ? `\n\n<b>Reason:</b> ${reason}` : '';
  const reasonAm = reason ? `\n\n<b>ምክንያት:</b> ${reason}` : '';
  const text = isAm
    ? `📝 <b>ምስጢርዎ አልታተመም</b>\n\n${input.number ? tag(input.number) : 'ምስጢርዎ'} ከተገመገመ በኋላ ለህትመት አልተፈቀደም።${reasonAm}\n\nየቴሌግራም የመገለጫ መረጃዎ አልተጋራም። ከማህበረሰቡ መመሪያ ጋር የሚስማማ አዲስ ምስጢር ማቅረብ ይችላሉ።`
    : `📝 <b>Your confession was not published</b>\n\n${input.number ? tag(input.number) : 'Your confession'} was reviewed and was not approved for publication.${reasonEn}\n\nYour Telegram profile details were not shared. You may submit a new confession that follows the community guidelines.`;
  return deliver(input.telegramId, text, {
    label: isAm ? '💬 ውይይቱን ይክፈቱ' : '💬 Open discussion',
    url: miniAppPostUrl(input.number),
    webApp: true,
  });
}

export async function notifyRevision(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
  note: string | null;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const note = input.note ? `\n\n<b>Reviewer note:</b> ${escapeHtml(preview(input.note, 220))}` : '';
  const text = isAm
    ? `✏️ <b>ማስተካከያ ያስፈልጋል</b>\n\nገምጋሚው ${tag(input.number)} ላይ ማስተካከያ ጠይቋል።${input.note ? `\n\n<b>የገምጋሚ ማስታወሻ:</b> ${escapeHtml(preview(input.note, 220))}` : ''}\n\nእባክዎ በማህበረሰቡ መመሪያ መሠረት ያስተካክሉና በ /submit እንደገና ያቅርቡ።`
    : `✏️ <b>Revision requested</b>\n\nA reviewer has requested a change to ${tag(input.number)}.${note}\n\nPlease update your text to follow the community guidelines, then submit it again using /submit.`;
  return deliver(input.telegramId, text);
}

/** The full alert (attachment, every detail, console buttons) lives in adminAlerts.ts. */
export async function notifyAdminsNewSubmission(input: { confessionId: string; source: AlertSource }): Promise<void> {
  await alertAdminsNewConfession(input);
}

export async function notifyAdminsNewReport(input: {
  number: number | null;
  reason: string;
  details: string | null;
}): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const recipients = await botAlertRecipients('reports');
  if (recipients.length === 0) return;
  const note = input.details ? `\n<b>Details:</b> ${escapeHtml(preview(input.details, 180))}` : '';
  const text = `🚩 <b>New report received</b>\n\n<b>Confession:</b> ${tag(input.number)}\n<b>Reason:</b> ${escapeHtml(input.reason)}${note}`;
  await Promise.allSettled(
    recipients.map((id) =>
      deliver(id, text, { label: 'Review in Staff Console', url: env.ADMIN_URL }),
    ),
  );
}
