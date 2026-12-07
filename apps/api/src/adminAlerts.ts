import { prisma, type ConfessionStatus } from '@dbu/database';
import { env } from './env.js';
import { readMedia, type MediaInfo, type MediaMime } from './media.js';
import { readCommentMedia } from './commentMedia.js';
import { miniAppCommentUrl, miniAppPostUrl } from './miniApp.js';
import { postTallies, type PostTally } from './queueDetails.js';
import { reactionsReceived, type ReactionsReceived } from './reactionStats.js';
import { callTelegram, escapeHtml, ReusableAttachment, visibleLength } from './telegramApi.js';
import { ensureUsername } from './userAliases.js';
import { botAlertRecipients, botModeratorIds, isBotOwnerTelegramId } from './botAdmins.js';

/*
 * The Telegram alert admins get for every new confession: the attachment
 * itself, every detail an admin needs to judge the post and its author, and
 * buttons that open the staff console where they act. Decisions stay in the
 * console, where the login records who made them. A post from Telegram is
 * already live when the alert arrives, so its alert links to the post and to
 * History, where it can be taken down; a post waiting in the queue gets the
 * review buttons.
 */

/** Telegram allows 1,024 characters in a caption and 4,096 in a message; text parts stay well under. */
const CAPTION_LIMIT = 1024;
const TEXT_LIMIT = 3500;
/** Room kept for the "continued (2/3)" heading at the top of each further part. */
const CONTINUATION_HEADING = 100;
const WAITING: ConfessionStatus[] = ['pending', 'under_review', 'revision_requested'];
const ZONE = 'Africa/Addis_Ababa';

export type AlertSource = 'bot' | 'miniapp' | 'web';

export interface AlertAuthor {
  userId: string;
  /** The name students see on this person's posts. */
  shownAs: string | null;
  /** Positive for a Telegram account, negative for a web visitor. */
  telegramId: bigint;
  username: string | null;
  name: string | null;
  joinedAt: Date;
  banned: boolean;
  posts: PostTally;
  reactions: number;
}

export interface AlertInput {
  confessionId: string;
  createdAt: Date;
  content: string;
  language: string;
  category: { nameEn: string; nameAm: string } | null;
  source: AlertSource;
  /** "published" when the post is already live; anything else is waiting for review. */
  status: ConfessionStatus;
  number: number | null;
  media: MediaInfo | null;
  /** True when the confession has an attachment that could not be read from storage. */
  mediaUnreadable?: boolean;
  waiting: number;
  openReports: number;
  author: AlertAuthor | null;
  consoleUrl: string;
  /** For moderators: the sender's Telegram account is left out. */
  hideIdentity?: boolean;
  /** True when the confession author is a hidden bot owner: hide account & reply buttons from alerts. */
  hideAuthorActions?: boolean;
}

export interface AlertButton {
  text: string;
  url?: string;
  callback_data?: string;
}

export interface AlertMessages {
  /** The whole card, when there is an attachment and the card fits under it as one caption. */
  caption: string | null;
  /** A short caption for the attachment when the card follows as separate messages. */
  mediaCaption: string | null;
  /** The card as text messages, in order. Also used if Telegram refuses the attachment. */
  texts: string[];
  keyboard: AlertButton[][];
}

const SOURCES: Record<AlertSource, string> = {
  bot: 'Bot chat',
  miniapp: 'Mini App in Telegram',
  web: 'Website, not signed in with Telegram',
};

const MEDIA_LABELS: Record<MediaMime, string> = {
  'image/jpeg': 'Photo · JPG',
  'image/png': 'Photo · PNG',
  'image/webp': 'Photo · WebP',
  'image/gif': 'GIF animation',
  'video/mp4': 'Video · MP4',
  'video/webm': 'Video · WebM',
  'video/quicktime': 'Video · MOV',
};

const ATTACHMENT_FAILED =
  '⚠️ <i>The attachment could not be shown in Telegram. Open it from the console with the button below.</i>';

const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const dateOnly = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, day: 'numeric', month: 'short', year: 'numeric' });

/** The short reference the student also sees on their receipt. */
export function reference(confessionId: string): string {
  return confessionId.slice(0, 6).toUpperCase();
}

function sizeLabel(bytes: number | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function mediaLabel(media: MediaInfo): string {
  const kind = MEDIA_LABELS[media.mime] ?? (media.type === 'image' ? 'Photo' : 'Video');
  return [kind, sizeLabel(media.size)].filter(Boolean).join(' · ');
}

function reportsLabel(count: number): string {
  if (count === 0) return 'no open reports';
  return count === 1 ? '1 open report' : `${count} open reports`;
}

function authorLines(author: AlertAuthor | null, hideIdentity = false): string[] {
  if (!author) return ['👤 <b>Author:</b> unknown, the account no longer exists'];
  const heading = hideIdentity ? '👤 <b>Author</b> <i>(Telegram account visible to admins only)</i>' : '👤 <b>Author</b> <i>(admins only)</i>';
  const lines = [heading, `<b>Shown to students as:</b> ${escapeHtml(author.shownAs ?? 'not set yet')}`];
  if (hideIdentity) {
    // nothing that names the person
  } else if (author.telegramId > 0n) {
    const handle = author.username ? `@${escapeHtml(author.username)}` : 'no @username';
    lines.push(`<b>Telegram:</b> ${[handle, author.name ? escapeHtml(author.name) : null].filter(Boolean).join(' · ')}`);
    lines.push(`<b>Telegram ID:</b> <code>${author.telegramId}</code>`);
  } else {
    lines.push('<b>Telegram:</b> none, this is a web visitor');
  }
  const posts = author.posts;
  lines.push(
    `<b>Joined:</b> ${dateOnly.format(author.joinedAt)} · ${author.banned ? '⛔ Banned' : 'Active'}`,
    `<b>History:</b> ${posts.total} sent · ${posts.published} published · ${posts.rejected} rejected · ${posts.removed} removed · ${posts.waiting} waiting`,
    `<b>Reactions received:</b> ${author.reactions}`,
  );
  return lines;
}

function details(input: AlertInput): string {
  const live = input.status === 'published';
  const category = input.category
    ? `${escapeHtml(input.category.nameEn)} · ${escapeHtml(input.category.nameAm)}`
    : 'None (shown as Other)';
  const heading = live
    ? ['📢 <b>New confession published</b>', input.number ? `#${input.number}` : null]
      .filter(Boolean)
      .join(' · ')
    : '📥 <b>New confession waiting for review</b>';
  return [
    heading,
    `<b>Ref</b> <code>${reference(input.confessionId)}</code> · ${dateTime.format(input.createdAt)} (Addis Ababa)`,
    '',
    `🏷 <b>Category:</b> ${category}`,
    `🌐 <b>Language:</b> ${input.language === 'am' ? 'Amharic' : 'English'}`,
    `📱 <b>Sent from:</b> ${SOURCES[input.source]}`,
    `📎 <b>Attachment:</b> ${input.media ? mediaLabel(input.media) : input.mediaUnreadable ? 'Could not be loaded' : 'None'}`,
    live
      ? `🚩 <b>Reports:</b> ${reportsLabel(input.openReports)}`
      : `⏳ <b>Queue:</b> ${input.waiting} waiting · ${reportsLabel(input.openReports)}`,
    '',
    ...authorLines(input.author, input.hideIdentity),
  ].join('\n');
}

/**
 * Cuts text into parts of at most the given lengths, preferring a line break or a space near the end
 * of each part. Every character is kept, so the parts join back into the original.
 */
function splitText(text: string, firstLimit: number, restLimit: number): string[] {
  const parts: string[] = [];
  let rest = text;
  let limit = Math.max(200, firstLimit);
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const lineBreak = window.lastIndexOf('\n');
    const space = window.lastIndexOf(' ');
    let cut = lineBreak >= limit * 0.6 ? lineBreak + 1 : space >= limit * 0.6 ? space + 1 : limit;
    // Never split the two halves of an emoji.
    const previous = rest.charCodeAt(cut - 1);
    if (previous >= 0xd800 && previous <= 0xdbff) cut -= 1;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
    limit = restLimit;
  }
  parts.push(rest);
  return parts;
}

function keyboard(input: AlertInput): AlertButton[][] {
  const author = input.author;
  const authorRow: AlertButton[] = author && !input.hideAuthorActions
    ? [
        ...(author.telegramId > 0n && !input.hideIdentity
          ? [{ text: '👤 Author’s account', callback_data: `mod:usr:${author.userId}` }]
          : []),
        { text: '💬 Their replies', callback_data: `mod:rep:${author.userId}` },
      ]
    : [];
  const reports: AlertButton = {
    text: input.openReports > 0 ? `🚩 Reports · ${input.openReports}` : '🚩 Reports',
    callback_data: 'mod:rpts',
  };
  if (input.status === 'published') {
    return [
      [{ text: '👀 View in the app', url: miniAppPostUrl(input.number) }],
      [{ text: '🗑 Remove post', callback_data: `mod:rm:${input.confessionId}` }],
      ...(authorRow.length > 0 ? [authorRow] : []),
      [reports, { text: '📊 Overview', callback_data: 'mod:ov' }],
    ];
  }
  return [
    [
      { text: '✅ Approve', callback_data: `mod:pub:${input.confessionId}` },
      { text: '❌ Reject', callback_data: `mod:rej:${input.confessionId}` },
    ],
    ...(authorRow.length > 0 ? [authorRow] : []),
    [{ text: `📋 Queue · ${input.waiting}`, callback_data: 'mod:q' }, reports],
    [
      { text: '📊 Overview', callback_data: 'mod:ov' },
      { text: '🗂 History', callback_data: 'mod:hist' },
    ],
  ];
}

/** Builds the alert for one confession. Pure, so the exact layout is easy to test. */
export function adminAlertMessages(input: AlertInput): AlertMessages {
  const ref = reference(input.confessionId);
  const head = details(input);
  const content = input.content;
  const heading = content
    ? `📝 <b>Full text</b> · ${Array.from(content).length.toLocaleString('en-US')} characters`
    : '📝 <b>Text:</b> No text, attachment only';
  const whole = content ? `${head}\n\n${heading}\n<blockquote>${escapeHtml(content)}</blockquote>` : `${head}\n\n${heading}`;

  let texts: string[];
  if (!content) {
    texts = [whole];
  } else {
    const opening = `${head}\n\n${heading}\n`;
    const parts = splitText(content, TEXT_LIMIT - visibleLength(opening), TEXT_LIMIT - CONTINUATION_HEADING);
    texts = parts.map((part, index) =>
      index === 0
        ? `${opening}<blockquote>${escapeHtml(part)}</blockquote>`
        : `📝 <b>Full text, continued (${index + 1}/${parts.length})</b> · Ref <code>${ref}</code>\n<blockquote>${escapeHtml(part)}</blockquote>`,
    );
  }

  const caption = input.media && visibleLength(whole) <= CAPTION_LIMIT ? whole : null;
  const mediaCaption =
    input.media && !caption ? `📎 <b>${mediaLabel(input.media)}</b> · Ref <code>${ref}</code>\nThe details and buttons follow below.` : null;
  return { caption, mediaCaption, texts, keyboard: keyboard(input) };
}

/* ---------- sending ---------- */

async function alertOne(chatId: string, messages: AlertMessages, file: ReusableAttachment | null, unreadable: boolean) {
  let attachmentFailed = unreadable;
  if (file) {
    const inCaption = messages.caption !== null;
    const result = await file.send(
      chatId,
      messages.caption ?? messages.mediaCaption ?? '',
      inCaption ? { inline_keyboard: messages.keyboard } : null,
    );
    const delivered = result === 'sent';
    if (delivered && inCaption) return;
    attachmentFailed = !delivered;
  }
  const [first = '', ...rest] = messages.texts;
  const texts = attachmentFailed ? [`${ATTACHMENT_FAILED}\n\n${first}`, ...rest] : messages.texts;
  for (const [index, text] of texts.entries()) {
    const last = index === texts.length - 1;
    await callTelegram(
      'sendMessage',
      {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...(last ? { reply_markup: { inline_keyboard: messages.keyboard } } : {}),
      },
      10_000,
      'alerts',
    );
  }
}

function noPosts(): PostTally {
  return { total: 0, published: 0, rejected: 0, removed: 0, waiting: 0 };
}

/** Tells every admin on Telegram about a new confession. Best effort: it never throws. */
export async function alertAdminsNewConfession(input: { confessionId: string; source: AlertSource }): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const recipients = await botAlertRecipients('confessions');
  if (recipients.length === 0) return;
  try {
    const confession = await prisma.confession.findUnique({
      where: { id: input.confessionId },
      select: {
        id: true,
        content: true,
        language: true,
        createdAt: true,
        status: true,
        confessionNumber: true,
        category: { select: { nameEn: true, nameAm: true } },
        author: {
          select: {
            id: true,
            alias: true,
            telegramId: true,
            telegramUsername: true,
            telegramFirstName: true,
            telegramLastName: true,
            isBanned: true,
            createdAt: true,
          },
        },
      },
    });
    if (!confession) return;
    const author = confession.author;
    const ownerAuthor = Boolean(author && isBotOwnerTelegramId(author.telegramId));
    let unreadable = false;
    const [waiting, openReports, tallies, reactions, file, shownAs] = await Promise.all([
      prisma.confession.count({ where: { status: { in: WAITING } } }),
      prisma.report.count({ where: { status: 'open' } }),
      author ? postTallies([author.id]) : Promise.resolve(new Map<string, PostTally>()),
      author ? reactionsReceived([author.id]) : Promise.resolve(new Map<string, ReactionsReceived>()),
      readMedia(confession.id).catch((error: unknown) => {
        unreadable = true;
        console.warn(`[alerts] Could not read the attachment of ${confession.id}: ${(error as Error).message}`);
        return null;
      }),
      author ? (author.alias ? Promise.resolve(author.alias) : ensureUsername(author.id).catch(() => null)) : Promise.resolve(null),
    ]);

    const card: AlertInput = {
      confessionId: confession.id,
      createdAt: confession.createdAt,
      content: confession.content,
      language: confession.language,
      category: confession.category,
      source: input.source,
      status: confession.status,
      number: confession.confessionNumber,
      media: file?.info ?? null,
      mediaUnreadable: unreadable,
      waiting,
      openReports,
      author: author
        ? {
            userId: author.id,
            shownAs,
            telegramId: author.telegramId,
            username: author.telegramUsername,
            name: [author.telegramFirstName, author.telegramLastName].filter(Boolean).join(' ') || null,
            joinedAt: author.createdAt,
            banned: author.isBanned,
            posts: tallies.get(author.id) ?? noPosts(),
            reactions: reactions.get(author.id)?.total ?? 0,
          }
        : null,
      consoleUrl: env.ADMIN_URL,
    };
    const messages = adminAlertMessages(ownerAuthor ? { ...card, hideIdentity: true, hideAuthorActions: true } : card);
    const redacted = adminAlertMessages(ownerAuthor ? { ...card, hideIdentity: true, hideAuthorActions: true } : { ...card, hideIdentity: true });
    const moderators = await botModeratorIds();

    const attachment = file ? new ReusableAttachment(file, `confession-${reference(confession.id)}`, 'alerts') : null;
    // One admin at a time, so the attachment is uploaded once and its copy reused.
    for (const chatId of recipients) {
      await alertOne(chatId, moderators.has(chatId) ? redacted : messages, attachment, unreadable);
    }
  } catch (error) {
    console.warn(`[alerts] Could not alert admins about confession ${input.confessionId}: ${(error as Error).message}`);
  }
}

/** Sends every admin a photo or voice comment alert with a quick Remove button. Best effort: never throws. */
export async function alertAdminsCommentMedia(commentId: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const recipients = await botAlertRecipients('commentMedia');
  if (recipients.length === 0) return;
  try {
    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: {
        id: true,
        content: true,
        mediaKind: true,
        mediaSeconds: true,
        asConfessor: true,
        confession: { select: { confessionNumber: true } },
        author: {
          select: {
            id: true,
            alias: true,
            telegramId: true,
            telegramUsername: true,
            telegramFirstName: true,
            telegramLastName: true,
          },
        },
      },
    });
    if (!comment || !comment.mediaKind) return;
    const file = await readCommentMedia(comment.id).catch((error: unknown) => {
      console.warn(`[alerts] Could not read comment attachment ${comment.id}: ${(error as Error).message}`);
      return null;
    });

    const num = comment.confession.confessionNumber;
    const postTag = num ? `#${num}` : 'post';
    const mediaTag = comment.mediaKind === 'photo'
      ? '📷 Photo comment'
      : `🎤 Voice comment${comment.mediaSeconds ? ` (${comment.mediaSeconds}s)` : ''}`;
    const author = comment.author;
    const ownerAuthor = Boolean(author && isBotOwnerTelegramId(author.telegramId));
    const who = !author
      ? 'Unknown sender'
      : ownerAuthor
        ? author.alias ?? 'Anonymous student'
        : author.telegramId > 0n
          ? [author.telegramFirstName, author.telegramLastName].filter(Boolean).join(' ')
            + (author.telegramUsername ? ` (@${author.telegramUsername})` : ` (${String(author.telegramId)})`)
          : `Web visitor (${author.alias ?? author.id.slice(0, 8)})`;
    const body = comment.content.trim()
      ? `\n\n${escapeHtml(comment.content.trim().slice(0, 500))}`
      : '';
    const captionFrom = (sender: string) =>
      `<b>${mediaTag}</b> on <b>${postTag}</b>${comment.asConfessor ? ' · as Author' : ''}\n${escapeHtml(sender)}${body}`;
    const moderators = await botModeratorIds();
    const repliesUrl = new URL(env.ADMIN_URL);
    repliesUrl.searchParams.set('section', 'replies');
    const keyboard = {
      inline_keyboard: [
        [{ text: '🗑 Remove', callback_data: `cmrm:${comment.id}` }],
        [
          { text: '👀 View in app', web_app: { url: miniAppCommentUrl(num, comment.id) } },
          { text: '🗂 Replies', url: repliesUrl.toString() },
        ],
      ],
    };

    const attachment = file
      ? new ReusableAttachment(
          { bytes: file.bytes, info: { mime: file.info.mime, seconds: comment.mediaSeconds ?? undefined } },
          `comment-${comment.id.slice(0, 8)}`,
          'alerts',
        )
      : null;

    for (const chatId of recipients) {
      const caption = captionFrom(moderators.has(chatId) ? author?.alias ?? 'Anonymous student' : who);
      const sent = attachment ? await attachment.send(chatId, caption, keyboard) : 'file-refused';
      if (sent === 'sent' || sent === 'chat-refused') continue;
      await callTelegram(
        'sendMessage',
        {
          chat_id: chatId,
          text: `${caption}\n\n<i>(Attachment preview unavailable)</i>`,
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          reply_markup: keyboard,
        },
        10_000,
        'alerts',
      );
    }
  } catch (error) {
    console.warn(`[alerts] Could not alert admins about comment ${commentId}: ${(error as Error).message}`);
  }
}
