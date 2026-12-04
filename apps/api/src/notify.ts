import { env } from './env.js';
import { prisma } from '@dbu/database';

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
  return number ? `#${String(number).padStart(4, '0')}` : 'your confession';
}

function channelUrl(): string {
  return process.env.TELEGRAM_CHANNEL_URL ?? 'https://t.me/dbuconfessions';
}

function miniAppUrl(): string {
  return process.env.MINIAPP_URL?.trim() || 'https://dbu-secret-bot.vercel.app/';
}

/**
 * Delivers one bot DM. Notifications are best effort: a blocked bot, a deleted
 * account or a Telegram outage must never break the request that triggered it.
 */
async function deliver(
  telegramId: bigint | string | null | undefined,
  html: string,
  button?: { label: string; url: string },
): Promise<boolean> {
  if (!env.TELEGRAM_BOT_TOKEN || telegramId === null || telegramId === undefined) return false;
  const payload: Record<string, unknown> = {
    chat_id: String(telegramId),
    text: html,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (button) payload.reply_markup = { inline_keyboard: [[{ text: button.label, url: button.url }]] };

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
  const text =
    lang(input.language) === 'am'
      ? '✅ <b>ተቀብለናል</b>\n\nማሳወቂያህ በግምገማ ሰልፍ ላይ ነው። ግምገማው አብዛኛውን ጊዜ በአንድ ሰዓት ውስጥ ያልቃል፣ ሲታተምም እዚህ እነግርሃለሁ።\n\nማንነትህ ሁልጊዜ የተጠበቀ ነው።'
      : '✅ <b>Received</b>\n\nYour confession is in the review queue. Reviews usually finish within an hour, and I will message you here the moment it is published.\n\nYou stay anonymous the whole time.';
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
    ? `💬 <b>አዲስ መልስ</b>\n\nአንድ ሰው ለማሳወቂያህ ${tag(input.number)} መልስ ሰጥቷል፦\n\n${quote}\n\nሙሉ ውይይቱን ለማንበብ ሚኒ አፕን ክፈት። ስምህ በጭራሽ አይታይም።`
    : `💬 <b>New reply</b>\n\nSomeone replied to your confession ${tag(input.number)}:\n\n${quote}\n\nOpen the Mini App to read the whole thread. Your name is never shown.`;
  return deliver(input.telegramId, text);
}

export async function notifyPublished(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const text = isAm
    ? `✅ <b>ማሳወቂያህ ታትሟል</b>\n\n${tag(input.number)} ተፈቅዶ አሁን በፊደሉ ላይ ይገኛል።\n\nበእምነትህ እናመሰግናለን። አሁንም ማንነትህ የተጠበቀ ነው።`
    : `✅ <b>Your confession is live</b>\n\n${tag(input.number)} was approved and is now in the feed.\n\nThank you for trusting us with it. You are still anonymous.`;
  return deliver(input.telegramId, text, { label: isAm ? 'ፊደሉን ክፈት' : 'Open the feed', url: channelUrl() });
}

export async function notifyNewConfessionToUsers(input: {
  number: number;
  content: string;
  categoryEn: string | null;
  categoryAm: string | null;
  authorTelegramId: bigint | null;
}): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;

  try {
    const users = await prisma.user.findMany({
      where: { telegramId: { gt: 0n } },
      select: { telegramId: true, language: true },
    });
    const audience = users.filter((user) => user.telegramId !== input.authorTelegramId);
    const url = miniAppUrl();

    for (let offset = 0; offset < audience.length; offset += 20) {
      const batch = audience.slice(offset, offset + 20);
      await Promise.allSettled(
        batch.map((user) => {
          const isAm = lang(user.language) === 'am';
          const category = isAm ? input.categoryAm : input.categoryEn;
          const teaser = escapeHtml(preview(input.content));
          const text = isAm
            ? `🚨 <b>አስቸኳይ ዜና</b>\n\n<b>አዲስ ምስጢር ታትሟል — #${String(input.number).padStart(4, '0')}</b>\n${category ? `\n<b>ምድብ:</b> ${escapeHtml(category)}` : ''}\n\n<i>“${teaser}”</i>`
            : `🚨 <b>BREAKING NEWS</b>\n\n<b>A new confession is live — #${String(input.number).padStart(4, '0')}</b>\n${category ? `\n<b>Topic:</b> ${escapeHtml(category)}` : ''}\n\n<i>“${teaser}”</i>`;
          return deliver(user.telegramId, text, {
            label: isAm ? '📖 አሁን አንብብ' : '📖 Read now',
            url,
          });
        }),
      );
      if (offset + batch.length < audience.length) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  } catch (error) {
    console.warn(`[notify] Could not broadcast a published confession: ${(error as Error).message}`);
  }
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

export async function notifyRejected(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
  reason: string | null;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const reason = input.reason ? `: ${escapeHtml(preview(input.reason, 220))}` : '.';
  const text = isAm
    ? `📝 <b>ማሳወቂያህ አልታተመም</b>\n\n${tag(input.number)} ተገምግሟል ነገር ግን የማህበረሰብ ደንቡን አላሟላም${reason}\n\nስለአንተ ምንም አልተጋራም። በፈለግህ ጊዜ አዲስ ማሳወቂያ መላክ ትችላለህ።`
    : `📝 <b>Your confession was not published</b>\n\n${tag(input.number)} was reviewed but does not meet the community rules${reason}\n\nNothing about you was shared. You can send a new one whenever you like.`;
  return deliver(input.telegramId, text);
}

export async function notifyRevision(input: {
  telegramId: bigint;
  language: string | null;
  number: number | null;
  note: string | null;
}): Promise<boolean> {
  const isAm = lang(input.language) === 'am';
  const note = input.note ? `: ${escapeHtml(preview(input.note, 220))}` : '.';
  const text = isAm
    ? `✏️ <b>አንድ ትንሽ ማስተካከያ ያስፈልጋል</b>\n\nገምጋሚው ${tag(input.number)} ላይ ማስተካከያ ጠይቋል${note}\n\nእንደገና ልክ እና ደግመን እንገምግመዋለን።`
    : `✏️ <b>A small change is needed</b>\n\nA reviewer asked for an edit to ${tag(input.number)}${note}\n\nSend it again and we will take another look.`;
  return deliver(input.telegramId, text);
}

export async function notifyAdminsNewSubmission(input: {
  confessionId: string;
  category: string | null;
  content: string;
  hasMedia?: boolean;
}): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || env.ADMIN_TELEGRAM_IDS.length === 0) return;
  const cat = input.category ? escapeHtml(input.category) : 'Other';
  const mediaNote = input.hasMedia ? ' · 📎 Attachment' : '';
  const excerpt = escapeHtml(preview(input.content, 200));
  const text = `🛎️ <b>New confession waiting for review</b>\n\n<b>Topic:</b> ${cat}${mediaNote}\n\n<i>“${excerpt}”</i>`;
  const reviewUrl = new URL(env.ADMIN_URL);
  reviewUrl.searchParams.set('review', input.confessionId);
  await Promise.allSettled(
    env.ADMIN_TELEGRAM_IDS.map((id) =>
      deliver(id, text, { label: 'Review & decide', url: reviewUrl.toString() }),
    ),
  );
}

export async function notifyAdminsNewReport(input: {
  number: number | null;
  reason: string;
  details: string | null;
}): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || env.ADMIN_TELEGRAM_IDS.length === 0) return;
  const note = input.details ? `\n<b>Details:</b> ${escapeHtml(preview(input.details, 180))}` : '';
  const text = `🚩 <b>New report on ${tag(input.number)}</b>\n\n<b>Reason:</b> ${escapeHtml(input.reason)}${note}`;
  await Promise.allSettled(
    env.ADMIN_TELEGRAM_IDS.map((id) =>
      deliver(id, text, { label: 'Review in Staff Console', url: env.ADMIN_URL }),
    ),
  );
}
