import { prisma } from '@dbu/database';
import { env } from './env.js';
import { readMedia } from './media.js';
import { miniAppPostUrl } from './miniApp.js';
import { callTelegram, escapeHtml, refusedByChat, ReusableAttachment, visibleLength, type InlineKeyboard } from './telegramApi.js';

/*
 * The message every student gets when a confession is published: the photo or
 * video itself, the confession in a quote, and buttons to read it in the app,
 * reply right here in the chat, or stop these messages. Each student gets it in
 * their own language.
 */

type Lang = 'en' | 'am';

const CAPTION_LIMIT = 1024;
const TEXT_LIMIT = 4096;
/** Longer confessions start folded, so they don't fill the chat; one tap opens them. */
const FOLD_AFTER_CHARS = 400;
const FOLD_AFTER_LINES = 6;
/** Telegram takes about 30 messages a second from one bot; 20 at a time leaves room for everything else. */
const BATCH_SIZE = 20;
const BATCH_PAUSE_MS = 1000;

const COPY: Record<Lang, { heading: (tag: string) => string; read: string; reply: string; stop: string; rest: string; attachment: string }> = {
  en: {
    heading: (tag) => `📰 <b>New confession</b> · <b>${tag}</b>`,
    read: '📖 Read & react',
    reply: '💬 Reply',
    stop: '🔕 Stop these messages',
    rest: '<i>Tap 📖 Read &amp; react to read the whole confession.</i>',
    attachment: '📎 <i>This confession has a photo or video. Tap 📖 Read &amp; react to see it.</i>',
  },
  am: {
    heading: (tag) => `📰 <b>አዲስ ምስጢር</b> · <b>${tag}</b>`,
    read: '📖 ለማንበብ ይክፈቱ',
    reply: '💬 ምላሽ ይስጡ',
    stop: '🔕 እነዚህን መልእክቶች ያቁሙ',
    rest: '<i>ሙሉውን ለማንበብ «📖 ለማንበብ ይክፈቱ»ን ይንኩ።</i>',
    attachment: '📎 <i>ይህ ምስጢር ፎቶ ወይም ቪዲዮ አለው። ለማየት «📖 ለማንበብ ይክፈቱ»ን ይንኩ።</i>',
  },
};

export interface PublishedConfession {
  confessionId: string;
  number: number;
  content: string;
  categoryEn: string | null;
  categoryAm: string | null;
  /** Left out: the author gets their own "your confession is published" message. */
  authorTelegramId: bigint | null;
}

function tagOf(number: number): string {
  return `#${String(number).padStart(4, '0')}`;
}

/** The start of `text` in at most `room` characters, cut after a word, with an ellipsis. */
function shorten(text: string, room: number): string {
  const hard = Math.max(1, room - 1);
  const wordBreak = Math.max(text.lastIndexOf(' ', hard), text.lastIndexOf('\n', hard));
  let end = wordBreak >= hard * 0.6 ? wordBreak : hard;
  // Never cut between the two halves of an emoji.
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return `${text.slice(0, end).trimEnd()}…`;
}

function quote(text: string): string {
  const fold = text.length > FOLD_AFTER_CHARS || text.split('\n').length > FOLD_AFTER_LINES;
  return `${fold ? '<blockquote expandable>' : '<blockquote>'}${escapeHtml(text)}</blockquote>`;
}

/**
 * The card in one language, within `limit` visible characters: the heading and category, the confession
 * (all of it when it fits, else its start and a pointer to the app), and optionally a note about the attachment.
 */
export function publishedCard(input: {
  lang: Lang;
  number: number;
  content: string;
  category: string | null;
  limit: number;
  attachmentNote: boolean;
}): string {
  const copy = COPY[input.lang];
  const head = [copy.heading(tagOf(input.number)), ...(input.category ? [`🏷 ${escapeHtml(input.category)}`] : [])].join('\n');
  const note = input.attachmentNote ? copy.attachment : null;
  const assemble = (body: string | null) => [head, body, note].filter((part) => part !== null).join('\n\n');

  const content = input.content.trim();
  if (!content) return assemble(null);
  // What the rest of the card leaves for the confession itself.
  const room = input.limit - visibleLength(assemble(''));
  if (content.length <= room) return assemble(quote(content));
  const rest = `\n${copy.rest}`;
  return assemble(`${quote(shorten(content, room - visibleLength(rest)))}${rest}`);
}

function keyboard(lang: Lang, input: PublishedConfession): InlineKeyboard {
  const copy = COPY[lang];
  return {
    inline_keyboard: [
      [
        { text: copy.read, web_app: { url: miniAppPostUrl(input.number) } },
        { text: copy.reply, callback_data: `reply:${input.confessionId}` },
      ],
      // The bot's "alerts:off" action turns these messages off for this student.
      [{ text: copy.stop, callback_data: 'alerts:off' }],
    ],
  };
}

/** Tells every student but the author about a newly published confession. Best effort: it never throws. */
export async function broadcastPublishedConfession(input: PublishedConfession): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  try {
    const users = await prisma.user.findMany({
      // Students who tapped 🔕 are left out; they still get messages about their own confessions.
      where: { telegramId: { gt: 0n }, notifyNewConfessions: true },
      select: { telegramId: true, language: true },
    });
    const audience = users.filter((user) => user.telegramId !== input.authorTelegramId);
    if (audience.length === 0) return;

    const file = await readMedia(input.confessionId).catch((error: unknown) => {
      console.warn(`[notify] Could not read the attachment of confession ${tagOf(input.number)}: ${(error as Error).message}`);
      return null;
    });
    const attachment = file ? new ReusableAttachment(file, `confession-${input.number}`, 'notify') : null;
    const uploadStatus = file?.info.type === 'image' && file.info.mime !== 'image/gif' ? 'upload_photo' : 'upload_video';
    const hasText = input.content.trim().length > 0;
    let fileRefused = false;

    const prepare = (lang: Lang) => {
      const card = { lang, number: input.number, content: input.content, category: lang === 'am' ? input.categoryAm : input.categoryEn };
      return {
        caption: publishedCard({ ...card, limit: CAPTION_LIMIT, attachmentNote: false }),
        text: publishedCard({ ...card, limit: TEXT_LIMIT, attachmentNote: false }),
        textWithNote: publishedCard({ ...card, limit: TEXT_LIMIT, attachmentNote: true }),
        keyboard: keyboard(lang, input),
      };
    };
    const cards = { en: prepare('en'), am: prepare('am') };

    const sendTo = async (user: { telegramId: bigint; language: string }) => {
      const card = cards[user.language === 'am' ? 'am' : 'en'];
      const chatId = String(user.telegramId);
      if (attachment && !fileRefused) {
        const result = await attachment.send(chatId, card.caption, card.keyboard);
        // Delivered, or this student can't be reached right now: a text card wouldn't get through either.
        if (result !== 'file-refused') return;
        fileRefused = true;
      }
      // A photo or video students can't see here is still worth opening in the app.
      const note = fileRefused || (!file && !hasText);
      await callTelegram(
        'sendMessage',
        {
          chat_id: chatId,
          text: note ? card.textWithNote : card.text,
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          reply_markup: card.keyboard,
        },
        10_000,
        'notify',
      );
    };

    let next = 0;
    // The file goes up once, to the first student who can take it; everyone after gets Telegram's copy.
    // A "sending a photo…" status first shows, without uploading anything, whether a student blocked the bot.
    while (attachment && !attachment.uploaded && !fileRefused && next < audience.length) {
      const user = audience[next]!;
      next += 1;
      const status = await callTelegram('sendChatAction', { chat_id: String(user.telegramId), action: uploadStatus }, 5_000, 'notify');
      if (!status.ok && refusedByChat(status)) continue;
      await sendTo(user);
    }
    for (let offset = next; offset < audience.length; offset += BATCH_SIZE) {
      const batch = audience.slice(offset, offset + BATCH_SIZE);
      await Promise.allSettled(batch.map(sendTo));
      if (offset + batch.length < audience.length) await new Promise((resolve) => setTimeout(resolve, BATCH_PAUSE_MS));
    }
  } catch (error) {
    console.warn(`[notify] Could not tell students about confession ${tagOf(input.number)}: ${(error as Error).message}`);
  }
}
