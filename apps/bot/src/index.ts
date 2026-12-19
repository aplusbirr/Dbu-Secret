import { randomBytes } from 'node:crypto';
import { Telegraf, Markup, session, Context } from 'telegraf';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPendingConfession, createPublishedConfession, prisma, readAutoPublish } from '@dbu/database';
import {
  BOT_ADMIN_MAX,
  DEFAULT_BOT_MENU_CONFIG,
  anonymousNameFor,
  normalizeTelegramId,
  normalizeTelegramUsername,
  resolveBotAlertRecipients,
  validateBotMenuConfig,
  type BotAdminAlerts,
  type BotAdminRecord,
  type BotAdminRole,
  type BotMenuButton,
  type BotMenuButtonId,
  type ResolvedBotStaffRole,
} from '@dbu/shared';
import { COMMENT_FLOOD_LIMIT, COMMENT_MAX_LENGTH } from '@dbu/types';
import { memoryStorage, type BotStorage, type SessionStore } from './storage.js';
import {
  envAdminTelegramIds,
  getBotStaffAccess,
  mutateBotAdmins,
  readBotAdmins,
  type AdminInvitePayload,
} from './botAdmins.js';

export { databaseStorage, memoryStorage, type BotStorage } from './storage.js';

const MIN_LEN = 10;
const DEFAULT_MINIAPP_URL = 'https://dbu-secret-bot.vercel.app/';
/** A submitted confession stays locked this long, so a late extra tap can't publish it twice. */
const SUBMITTED_LOCK_MS = 10 * 60 * 1000;
/** Category names longer than this get a full-width button so phones don't cut them off. */
const LONG_CATEGORY_NAME = 14;

/** The same emoji the mini app uses (apps/miniapp/src/data.ts), so a category looks alike in both. */
const CATEGORY_EMOJI: Record<string, string> = {
  crush: '💘',
  'love-relationships': '💌',
  sex: '🔥',
  friendship: '🤝',
  school: '📚',
  career: '💼',
  personal: '🌱',
  family: '🏠',
  money: '💸',
  faith: '🕊️',
  funny: '😂',
  other: '🗂️',
};

interface SubmitState {
  content?: string;
  language?: 'en' | 'am';
  categorySlug?: string;
}

interface ReplyState {
  confessionId: string;
  language: 'en' | 'am';
  /** Set when answering one comment (the "💬 Reply" under a reply notice): the reply joins its thread. */
  replyToId?: string;
}

/** Students see a comment only while it, and its thread's top-level comment, are published. */
const VISIBLE_COMMENT = {
  status: 'published',
  OR: [{ parentId: null }, { parent: { status: 'published' } }],
};

interface AddBotAdminState {
  step: 'await_target' | 'await_role';
  target?: {
    telegramId: string;
    label: string;
    username: string | null;
  };
}

interface SessionData {
  submit?: SubmitState;
  reply?: ReplyState;
  addBotAdmin?: AddBotAdminState;
}

interface Ctx extends Context {
  session: SessionData;
}

type Lang = 'en' | 'am';
type InlineMarkup = ReturnType<typeof Markup.inlineKeyboard>;

interface CategoryOption {
  slug: string;
  nameEn: string;
  nameAm: string;
}

function tr(lang: Lang) {
  const en = {
    welcome: (name: string) => [
      `*Welcome to DBU Secret*`,
      `_A space to share stories and perspectives anonymously._`,
      ``,
      `Your public display name is *${name}*. Your Telegram profile details are not shown with a published confession.`,
      ``,
      `Admins check confessions and remove anything that breaks the rules. Use the menu below to submit, explore the feed, or learn about privacy.`,
    ].join('\n'),
    submitPrompt: `✍️ Please send your confession as a single message (at least ${MIN_LEN} characters).\n\nSend /cancel at any time to stop.`,
    tooShort: `Please provide at least ${MIN_LEN} characters. You can try again or send /cancel to stop.`,
    categoryPrompt: `Select the category that best fits your confession, or choose Skip.`,
    reviewPrompt: `Please review your confession and category before submitting.`,
    reviewCategory: `Category`,
    shortenedPreview: `Preview shortened. The full text will be submitted.`,
    sessionExpired: `This draft has expired. Tap “Start again” to write a new one.`,
    editing: `Starting a new draft. Please send the updated confession below.`,
    replyPrompt: (tag: string) => `💬 Replying to confession ${tag}\n\nWrite your comment in one message. It will be visible in the discussion, but your Telegram profile details will not be shown. Avoid including identifying information.\n\nSend /cancel to stop.`,
    replyEmpty: `Please write a comment before sending it.`,
    replyUnavailable: `This confession is no longer available for replies.`,
    replyNotAllowed: `You cannot comment right now. If you believe this is an error, please contact the moderation team.`,
    replyTooLong: (max: string) => `Comments can be at most ${max} characters. Shorten it and send it again, or send /cancel to stop.`,
    replyTooFast: `You're commenting very fast. Wait a moment, then send it again.`,
    replyPosted: (tag: string) => `✅ Your comment on confession ${tag} has been posted.`,
    replyToCommentPrompt: (tag: string) => `💬 Replying to a comment on confession ${tag}\n\nWrite your reply in one message. It will appear under that comment; your Telegram profile details will not be shown.\n\nSend /cancel to stop.`,
    replyToCommentPosted: (tag: string) => `✅ Your reply on confession ${tag} has been posted.`,
    replyCancelled: `Reply cancelled.`,
    commentNotice: (tag: string, comment: string) => `💬 <b>New comment on your confession ${tag}</b>\n\n<i>“${comment}”</i>`,
    published: (tag: string) => `✅ *Published* — ${tag} is now live in the feed.\n\nYour Telegram profile details are not shown publicly. Admins may remove posts that break the community rules.`,
    received: (ref: string) => `✅ *Submission received* — reference *${ref}*\n\nYour confession has been added to the moderation queue and will be reviewed before publication. We’ll send you an update when a decision is made. Your Telegram profile details will not appear with a published confession.`,
    /** `button` is the review's send button as it shows now: Publish, or Submit for review. */
    postingLimit: (limit: PostingLimit, button: string) => {
      const hours = limit.minutes / 60;
      const span = Number.isInteger(hours) ? `${hours} hour${hours === 1 ? '' : 's'}` : `${limit.minutes} minutes`;
      return limit.limit === 'burst'
        ? `⏳ You've posted ${limit.max} confessions in the last ${span}. Please wait a few minutes, then tap ${button} again. Your draft is kept.`
        : `⏳ You've posted ${limit.max} confessions in the last ${span}, the most allowed. Your draft is kept, so you can tap ${button} again later.`;
    },
    notAllowed: `We’re unable to accept a submission from this account at the moment. If you believe this is an error, please contact the moderation team.`,
    cancelled: `Submission cancelled. Nothing was sent.`,
    name: (name: string) => `Your public display name is *${name}*.\n\nIt is used to identify your posts in the app; your Telegram profile details are not shown publicly.`,
    privacy: [
      `*Privacy and anonymity*`,
      `· Your Telegram profile details are not displayed with published confessions.`,
      `· Admins check confessions and remove anything that breaks the rules.`,
      `· Please avoid including names or other details that could identify you or someone else.`,
    ].join('\n'),
    help: [
      `*DBU Secret — Help*`,
      `/start — open the welcome menu`,
      `/submit — submit a confession`,
      `/name — view your public display name`,
      `/privacy — read our privacy guidance`,
      `/cancel — cancel the current submission or reply`,
      // Escaped: in Telegram Markdown a bare "_" pair turns "en · /lang" into italics.
      `/lang\\_en · /lang\\_am — change language`,
    ].join('\n'),
    language: (l: Lang) => (l === 'am' ? `ቋንቋው ወደ አማርኛ ተቀይሯል።` : `Language changed to English.`),
    buttons: {
      open: '✨ Open DBU Secret',
      write: '✍️ Write a confession',
      writeAnother: '✍️ Write another',
      startAgain: '✍️ Start again',
      privacy: '🔒 Privacy',
      help: '❓ Help',
      channel: '📣 Channel',
      switchLanguage: '🌐 አማርኛ',
      back: '◀️ Back',
      menu: '🏠 Menu',
      submit: '✅ Publish confession',
      submitForReview: '✅ Submit for review',
      changeCategory: '🏷️ Change category',
      editText: '✏️ Edit text',
      cancel: '✖️ Cancel',
      skip: '⏭️ Skip',
      reply: '💬 Reply',
      viewComments: '👀 View comments',
      viewInApp: '👀 View in the app',
      staff: '🛡️ Staff console',
    },
    placeholders: {
      confession: 'Type your confession…',
      comment: 'Write your comment…',
    },
    toasts: {
      sending: '⏳ Sending…',
      alreadySent: '✅ Already sent',
    },
    commands: [
      { command: 'start', description: 'Welcome and main menu' },
      { command: 'submit', description: 'Write a confession' },
      { command: 'privacy', description: 'How your anonymity is protected' },
      { command: 'name', description: 'Your anonymous display name' },
      { command: 'cancel', description: 'Cancel what you are doing' },
      { command: 'help', description: 'All commands' },
    ],
  };
  const am = {
    welcome: (name: string) => [
      `*ወደ ደብረ ብርሃን ምስጢሮች እንኳን በደህና መጡ*`,
      `_ልምዶችዎንና ሀሳቦችዎን በስም-አልባነት ያካፍሉ።_`,
      ``,
      `በይፋ የሚታይ ስምዎ *${name}* ነው። ምስጢር ሲታተም የቴሌግራም የመገለጫ መረጃዎ አይታይም።`,
      ``,
      `አስተዳዳሪዎች ምስጢሮችን ይመለከታሉ፤ ህግ የሚጥሱትን ያስወግዳሉ። ለማቅረብ፣ ዜናውን ለማንበብ ወይም ስለ ግላዊነት ለማወቅ ከታች ያለውን ምናሌ ይጠቀሙ።`,
    ].join('\n'),
    submitPrompt: `✍️ እባክዎ ምስጢርዎን በአንድ መልእክት ይላኩ (ቢያንስ ${MIN_LEN} ቁምፊዎች)።\n\nለማቋረጥ በማንኛውም ጊዜ /cancel ይላኩ።`,
    tooShort: `እባክዎ ቢያንስ ${MIN_LEN} ቁምፊዎች ያሉትን ጽሑፍ ያስገቡ። እንደገና ይሞክሩ ወይም ለማቋረጥ /cancel ይላኩ።`,
    categoryPrompt: `ለምስጢርዎ ተስማሚ የሆነውን ምድብ ይምረጡ ወይም “ዝለል” ይምረጡ።`,
    reviewPrompt: `ከማቅረብዎ በፊት ምስጢርዎንና ምድቡን ይገምግሙ።`,
    reviewCategory: `ምድብ`,
    shortenedPreview: `ቅድመ እይታው ተቆርጧል፤ ሙሉው ጽሑፍ ይቀርባል።`,
    sessionExpired: `ይህ ረቂቅ ጊዜው አልፏል። አዲስ ለመጻፍ “እንደገና ጀምር”ን ይጫኑ።`,
    editing: `አዲስ ረቂቅ እየጀመርን ነው። እባክዎ የተሻሻለውን ምስጢር ከታች ይላኩ።`,
    replyPrompt: (tag: string) => `💬 ለ ${tag} ምስጢር ምላሽ እየሰጡ ነው።\n\nአስተያየትዎን በአንድ መልእክት ይጻፉ። በውይይቱ ውስጥ ለሌሎች ይታያል፤ የቴሌግራም የመገለጫ መረጃዎ ግን አይታይም። እርስዎን ሊለዩ የሚችሉ መረጃዎችን አያካትቱ።\n\nለማቋረጥ /cancel ይላኩ።`,
    replyEmpty: `እባክዎ ከመላክዎ በፊት አስተያየት ይጻፉ።`,
    replyUnavailable: `ለዚህ ምስጢር አስተያየት መስጠት አይቻልም።`,
    replyNotAllowed: `በአሁኑ ጊዜ አስተያየት መስጠት አይችሉም። ይህ ስህተት እንደሆነ ካመኑ እባክዎ የግምገማ ቡድኑን ያነጋግሩ።`,
    replyTooLong: (max: string) => `አስተያየት ቢበዛ ${max} ቁምፊዎች ሊኖሩት ይችላል። አሳጥረው እንደገና ይላኩ፣ ወይም ለማቋረጥ /cancel ይላኩ።`,
    replyTooFast: `በጣም በፍጥነት አስተያየት እየሰጡ ነው። ትንሽ ቆይተው እንደገና ይላኩ።`,
    replyPosted: (tag: string) => `✅ በ ${tag} ምስጢር ላይ የጻፉት አስተያየት ታትሟል።`,
    replyToCommentPrompt: (tag: string) => `💬 በምስጢር ${tag} ላይ ላለ አስተያየት ምላሽ እየሰጡ ነው።\n\nምላሽዎን በአንድ መልእክት ይጻፉ። ከዚያ አስተያየት ስር ይታያል፤ የቴሌግራም የመገለጫ መረጃዎ አይታይም።\n\nለማቋረጥ /cancel ይላኩ።`,
    replyToCommentPosted: (tag: string) => `✅ በምስጢር ${tag} ላይ የጻፉት ምላሽ ታትሟል።`,
    replyCancelled: `ምላሹ ተሰርዟል።`,
    commentNotice: (tag: string, comment: string) => `💬 <b>በምስጢርዎ ${tag} ላይ አዲስ አስተያየት</b>\n\n<i>“${comment}”</i>`,
    published: (tag: string) => `✅ *ታትሟል* — ${tag} አሁን በዜናው ውስጥ ይታያል።\n\nየቴሌግራም የመገለጫ መረጃዎ በይፋ አይታይም። ህጎቹን የሚጥሱ ልጥፎችን አስተዳዳሪዎች ከሪፖርት በኋላ ሊያስወግዱ ይችላሉ።`,
    received: (ref: string) => `✅ *ማቅረቢያዎ ደርሶናል* — ማጣቀሻ *${ref}*\n\nምስጢርዎ ለግምገማ ወደ ሰልፉ ተጨምሯል፤ ከመታተሙ በፊት ቡድናችን ይገመግመዋል። ውሳኔ ሲደርስ በዚህ ቦት እናሳውቅዎታለን። የቴሌግራም የመገለጫ መረጃዎ በታተመው ምስጢር ላይ አይታይም።`,
    postingLimit: (limit: PostingLimit, button: string) => {
      const hours = limit.minutes / 60;
      const span = Number.isInteger(hours) ? `${hours} ሰዓት` : `${limit.minutes} ደቂቃ`;
      return limit.limit === 'burst'
        ? `⏳ በ${span} ውስጥ ${limit.max} ምስጢሮችን ልከዋል። ጥቂት ደቂቃዎች ጠብቀው «${button}»ን እንደገና ይንኩ። ረቂቅዎ ተቀምጧል።`
        : `⏳ በ${span} ውስጥ የሚፈቀደውን ${limit.max} ምስጢሮች ልከዋል። ረቂቅዎ ተቀምጧል፤ ቆየት ብለው «${button}»ን እንደገና ይንኩ።`;
    },
    notAllowed: `በአሁኑ ጊዜ ከዚህ መለያ ማቅረቢያ መቀበል አንችልም። ይህ ስህተት እንደሆነ ካመኑ እባክዎ የግምገማ ቡድኑን ያነጋግሩ።`,
    cancelled: `ማቅረቢያው ተሰርዟል። ምንም አልተላከም።`,
    name: (name: string) => `በይፋ የሚታይ ስምዎ *${name}* ነው።\n\nበመተግበሪያው ውስጥ ልጥፎችዎን ለመለየት ይጠቅማል፤ የቴሌግራም የመገለጫ መረጃዎ በይፋ አይታይም።`,
    privacy: [
      `*ግላዊነትና ስም-አልባነት*`,
      `· ምስጢርዎ ሲታተም የቴሌግራም የመገለጫ መረጃዎ አይታይም።`,
      `· አስተዳዳሪዎች ምስጢሮችን ይመለከታሉ፤ ህግ የሚጥሱትን ያስወግዳሉ።`,
      `· እርስዎን ወይም ሌላ ሰውን ሊለዩ የሚችሉ ስሞችንና ዝርዝሮችን ከማስገባት ይቆጠቡ።`,
    ].join('\n'),
    help: [
      `*ደብረ ብርሃን ምስጢሮች — እገዛ*`,
      `/start — የመግቢያ ምናሌን ክፈት`,
      `/submit — ምስጢር አቅርብ`,
      `/name — በይፋ የሚታይ ስምህን ተመልከት`,
      `/privacy — የግላዊነት መመሪያን አንብብ`,
      `/cancel — ማቅረቢያን ወይም ምላሽን ሰርዝ`,
      `/lang\\_en · /lang\\_am — ቋንቋ ቀይር`,
    ].join('\n'),
    language: (l: Lang) => (l === 'am' ? `ቋንቋው ወደ አማርኛ ተቀይሯል።` : `Language changed to English.`),
    buttons: {
      open: '✨ DBU Secret ክፈት',
      write: '✍️ ምስጢር ጻፍ',
      writeAnother: '✍️ ሌላ ጻፍ',
      startAgain: '✍️ እንደገና ጀምር',
      privacy: '🔒 ግላዊነት',
      help: '❓ እገዛ',
      channel: '📣 ቻናል',
      switchLanguage: '🌐 English',
      back: '◀️ ተመለስ',
      menu: '🏠 ምናሌ',
      submit: '✅ ምስጢርን አትም',
      submitForReview: '✅ ለግምገማ አቅርብ',
      changeCategory: '🏷️ ምድብ ቀይር',
      editText: '✏️ ጽሑፉን አስተካክል',
      cancel: '✖️ ሰርዝ',
      skip: '⏭️ ዝለል',
      reply: '💬 አስተያየት ስጥ',
      viewComments: '👀 አስተያየቶችን ተመልከት',
      viewInApp: '👀 በመተግበሪያው ተመልከት',
      staff: '🛡️ የአስተዳዳሪ ማዕከል',
    },
    placeholders: {
      confession: 'ምስጢርዎን ይጻፉ…',
      comment: 'አስተያየትዎን ይጻፉ…',
    },
    toasts: {
      sending: '⏳ በመላክ ላይ…',
      alreadySent: '✅ አስቀድሞ ተልኳል',
    },
    commands: [
      { command: 'start', description: 'መግቢያና ዋና ምናሌ' },
      { command: 'submit', description: 'ምስጢር ጻፍ' },
      { command: 'privacy', description: 'ስም-አልባነትዎ እንዴት እንደሚጠበቅ' },
      { command: 'name', description: 'በይፋ የሚታይ ስምዎ' },
      { command: 'cancel', description: 'የጀመሩትን ሂደት ሰርዝ' },
      { command: 'help', description: 'ሁሉም ትዕዛዞች' },
    ],
  };
  return lang === 'am' ? am : en;
}

function miniAppUrl(): string {
  const base = process.env.MINIAPP_URL?.trim() || DEFAULT_MINIAPP_URL;
  try {
    const url = new URL(base);
    if (url.hostname === 'dbu-secret-bot.vercel.app') {
      url.pathname = '/telegram/';
      url.search = '';
      url.searchParams.set('v', '7a94ee7');
    }
    return url.toString();
  } catch {
    return base;
  }
}

/** Telegram IDs from env (Root bot owners — kept hidden from non-owners). */
function adminTelegramIds(): string[] {
  return envAdminTelegramIds();
}

function isOwnerTelegramId(telegramId: bigint | string | number | null | undefined): boolean {
  if (telegramId === null || telegramId === undefined) return false;
  const raw = String(telegramId).trim();
  return raw ? adminTelegramIds().includes(raw) : false;
}

function adminConsoleUrl(params: Record<string, string> = {}): string {
  const url = new URL(process.env.ADMIN_URL?.trim() || 'https://dbu-secret-bot.vercel.app/admin');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function botUsernameFrom(ctx: Ctx): string {
  return (ctx.botInfo?.username || process.env.TELEGRAM_BOT_USERNAME || 'dbusecretbot').trim().replace(/^@+/, '');
}

/** Every console section as a button, with the live counts that need attention. */
async function staffConsole(openedFromMenu: boolean, role: ResolvedBotStaffRole = 'root') {
  const [waiting, openReports, autoPublish, botAdminsConfig] = await Promise.all([
    prisma.confession.count({ where: { status: { in: ['pending', 'under_review', 'revision_requested'] } } }),
    prisma.report.count({ where: { status: 'open' } }),
    readAutoPublish(),
    readBotAdmins(),
  ]);
  const envIds = role === 'root' ? adminTelegramIds() : [];
  const visibleAdmins = role === 'root'
    ? botAdminsConfig.admins
    : botAdminsConfig.admins.filter((a) => !isOwnerTelegramId(a.telegramId));
  const filteredConfig = { ...botAdminsConfig, admins: visibleAdmins };
  const activeBotAdmins = resolveBotAlertRecipients(envIds, filteredConfig).length;
  const totalBotAdmins = new Set([...envIds, ...visibleAdmins.map((a) => a.telegramId)]).size;
  const canManageBotAdmins = role === 'root' || role === 'admin';

  const open = (label: string, section: string) => Markup.button.url(label, adminConsoleUrl({ section }));
  const text = [
    '🛡️ *DBU Secret · Staff console*',
    '',
    `⏳ *${waiting}* waiting for review`,
    `🚩 *${openReports}* open ${openReports === 1 ? 'report' : 'reports'}`,
    `👑 *${activeBotAdmins}* bot ${activeBotAdmins === 1 ? 'admin' : 'admins'} active`,
    autoPublish
      ? '⚡ Auto-post: *On* (Telegram posts go live at once)'
      : '⏸ Auto-post: *Off* (every confession waits for approval)',
    '',
    'Choose a section to open it. Sign in first if the console asks.',
  ].join('\n');
  const keyboard = Markup.inlineKeyboard([
    [open('📊 Overview', 'overview'), open(`📋 Review queue · ${waiting}`, 'queue')],
    [open(openReports > 0 ? `🚩 Reports · ${openReports}` : '🚩 Reports', 'reports'), open('🗂 History', 'history')],
    [open('💬 Replies', 'replies'), open('👥 Users', 'users')],
    [open('📣 Broadcast', 'broadcast'), open('🔘 Bot buttons', 'buttons')],
    [open('🧑‍💼 Staff accounts', 'staff'), open(autoPublish ? '⚡ Auto-post · On' : '⏸ Auto-post · Off', 'autopost')],
    canManageBotAdmins
      ? [
          Markup.button.callback(`👑 Bot admins · ${totalBotAdmins}`, 'admins:list'),
          Markup.button.callback('➕ Add bot admin', 'admins:add'),
        ]
      : [Markup.button.callback('🔔 My alert settings', 'admins:myalerts')],
    ...(openedFromMenu ? [[Markup.button.callback(tr('en').buttons.back, 'menu')]] : []),
  ]);
  return { text, keyboard };
}

function miniAppActionUrl(params: Record<string, string>): string {
  const url = new URL(miniAppUrl());
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

/** Opens the mini app with one confession in focus (the app reads ?post=<number>). */
function miniAppPostUrl(number: number | null): string {
  const base = miniAppUrl();
  if (!number) return base;
  try {
    const url = new URL(base);
    url.searchParams.set('post', String(number));
    return url.toString();
  } catch {
    return base;
  }
}

/** Opens the Mini App on one confession with its comments open, scrolled to one comment. */
function miniAppCommentUrl(number: number | null, commentId: string): string {
  const base = miniAppPostUrl(number);
  if (!number) return base;
  try {
    const url = new URL(base);
    url.searchParams.set('comment', commentId);
    return url.toString();
  } catch {
    return base;
  }
}

async function mainMenu(lang: Lang, staff = false) {
  const rows = await prisma.$queryRaw<Array<{ config: unknown }>>`
    SELECT config FROM bot_menu_settings WHERE id = 'main' LIMIT 1
  `;
  const saved = rows[0] ? validateBotMenuConfig(rows[0].config) : null;
  if (saved && !saved.ok) {
    console.warn(`[bot] Ignoring invalid saved menu buttons: ${saved.message}`);
  }
  const config = saved?.ok ? saved.config : DEFAULT_BOT_MENU_CONFIG;
  const buttons = new Map<BotMenuButtonId, BotMenuButton>(config.buttons.map((button) => [button.id, button]));
  const label = (id: BotMenuButtonId) => {
    const button = buttons.get(id);
    return lang === 'am' ? button?.labelAm : button?.labelEn;
  };
  const enabled = (id: BotMenuButtonId) => buttons.get(id)?.enabled === true;
  const rowsToShow = [
    enabled('open') ? [Markup.button.webApp(label('open')!, miniAppUrl())] : [],
    enabled('write') ? [Markup.button.webApp(label('write')!, miniAppActionUrl({ compose: 'write' }))] : [],
    [
      ...(enabled('privacy') ? [Markup.button.webApp(label('privacy')!, miniAppActionUrl({ tab: 'profile', view: 'privacy' }))] : []),
      ...(enabled('help') ? [Markup.button.webApp(label('help')!, miniAppActionUrl({ tab: 'profile', view: 'rules' }))] : []),
    ],
    [
      ...(enabled('channel') ? [Markup.button.webApp(label('channel')!, miniAppActionUrl({ tab: 'feed' }))] : []),
      // Switches the bot itself, in place; opening the app in the other language left the bot unchanged.
      ...(enabled('language') ? [Markup.button.callback(label('language')!, 'lang')] : []),
    ],
    staff ? [Markup.button.callback(tr(lang).buttons.staff, 'admin')] : [],
  ].filter((row) => row.length > 0);
  return Markup.inlineKeyboard(rowsToShow);
}

/** Under Privacy and Help: a way back, plus the main action. */
function infoKeyboard(lang: Lang, openedFrom: 'menu' | 'command') {
  const b = tr(lang).buttons;
  return Markup.inlineKeyboard([[
    Markup.button.callback(openedFrom === 'menu' ? b.back : b.menu, 'menu'),
    Markup.button.callback(b.write, 'write'),
  ]]);
}

/** After a cancelled or expired draft: no dead end and no command to type. */
function restartKeyboard(lang: Lang) {
  const b = tr(lang).buttons;
  return Markup.inlineKeyboard([[
    Markup.button.callback(b.startAgain, 'write'),
    Markup.button.callback(b.menu, 'menu'),
  ]]);
}

/** After sending: open the post (or the app, while it waits for review without a number) or write another. */
function submittedKeyboard(lang: Lang, number: number | null) {
  const b = tr(lang).buttons;
  return Markup.inlineKeyboard([
    [Markup.button.webApp(b.open, miniAppPostUrl(number))],
    [Markup.button.callback(b.writeAnother, 'write')],
  ]);
}

function commentNoticeKeyboard(lang: Lang, confession: { id: string; confessionNumber: number | null }) {
  const b = tr(lang).buttons;
  return Markup.inlineKeyboard([[
    Markup.button.callback(b.reply, `reply:${confession.id}`),
    Markup.button.webApp(b.viewComments, miniAppPostUrl(confession.confessionNumber)),
  ]]);
}

function confessionTag(number: number | null, lang: Lang): string {
  if (number) return `#${number}`;
  return lang === 'am' ? 'ይህ ምስጢር' : 'this confession';
}

interface PostingLimit {
  limit: 'burst' | 'daily';
  max: number;
  minutes: number;
}

/** The posting limit createPublishedConfession refused with, or null for any other error. */
function postingLimitOf(error: unknown): PostingLimit | null {
  if (!(error instanceof Error) || error.name !== 'PostingLimitError') return null;
  const { limit, max, minutes } = error as Error & Partial<Record<keyof PostingLimit, unknown>>;
  if ((limit !== 'burst' && limit !== 'daily') || typeof max !== 'number' || typeof minutes !== 'number') return null;
  return { limit, max, minutes };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function commentPreview(value: string, max = 180): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function categoryName(category: CategoryOption, lang: Lang): string {
  return lang === 'am' ? category.nameAm : category.nameEn;
}

function categoryLabel(category: CategoryOption, lang: Lang): string {
  const emoji = CATEGORY_EMOJI[category.slug];
  return emoji ? `${emoji} ${categoryName(category, lang)}` : categoryName(category, lang);
}

/** Two buttons per row. A long label gets its own row; a short one waits for the next short one. */
function pairUp<T>(items: Array<{ button: T; wide: boolean }>): T[][] {
  const rows: T[][] = [];
  let waiting: T | undefined;
  for (const { button, wide } of items) {
    if (wide) {
      rows.push([button]);
    } else if (waiting === undefined) {
      waiting = button;
    } else {
      rows.push([waiting, button]);
      waiting = undefined;
    }
  }
  if (waiting !== undefined) rows.push([waiting]);
  return rows;
}

async function categoriesKeyboard(lang: Lang) {
  const categories: CategoryOption[] = await prisma.category.findMany({ orderBy: { sortOrder: 'asc' } });
  const b = tr(lang).buttons;
  const rows = pairUp(
    categories.map((category) => ({
      button: Markup.button.callback(categoryLabel(category, lang), `cat:${category.slug}`),
      wide: Array.from(categoryName(category, lang)).length > LONG_CATEGORY_NAME,
    })),
  );
  rows.push([Markup.button.callback(b.skip, 'cat:skip'), Markup.button.callback(b.cancel, 'confession:cancel')]);
  return Markup.inlineKeyboard(rows);
}

function reviewKeyboard(lang: Lang, slug: string, autoPublish: boolean) {
  const b = tr(lang).buttons;
  // The button carries its category so Submit still works after a restart clears the session.
  // Telegram caps callback data at 64 bytes; an unusually long slug falls back to the session.
  const confirm = `confession:confirm:${slug}`;
  return Markup.inlineKeyboard([
    // Named for what happens now; the send itself checks Auto-post again, in case an admin changed it.
    [Markup.button.callback(autoPublish ? b.submit : b.submitForReview, Buffer.byteLength(confirm) <= 64 ? confirm : 'confession:confirm')],
    [
      Markup.button.callback(b.changeCategory, 'confession:category'),
      Markup.button.callback(b.editText, 'confession:edit'),
    ],
    [Markup.button.callback(b.cancel, 'confession:cancel')],
  ]);
}

function callbackMessage(ctx: Ctx) {
  return ctx.callbackQuery && 'message' in ctx.callbackQuery ? ctx.callbackQuery.message : undefined;
}

/** The user's draft that the tapped prompt replies to (category and review messages reply to it). */
function repliedDraft(ctx: Ctx): string | undefined {
  const message = callbackMessage(ctx);
  if (!message || !('reply_to_message' in message)) return undefined;
  const replied = message.reply_to_message as { text?: string } | undefined;
  return replied?.text?.trim() || undefined;
}

function callbackMessageKey(ctx: Ctx): string | undefined {
  const message = callbackMessage(ctx);
  return message ? `${message.chat.id}:${message.message_id}` : undefined;
}

/** Stops the button's loading spinner. A tap too old to answer (e.g. sent during a restart) still runs. */
async function ack(ctx: Ctx, text?: string, alert = false): Promise<void> {
  try {
    await ctx.answerCbQuery(text, alert ? { show_alert: true } : undefined);
  } catch {
    // Telegram accepts an answer only within ~15 seconds of the tap.
  }
}

/** Shows a screen on the tapped message itself, so the chat doesn't fill up with menus. */
async function show(
  ctx: Ctx,
  text: string,
  keyboard: InlineMarkup,
  parseMode: boolean | 'Markdown' | 'HTML' = false,
): Promise<void> {
  const mode = parseMode === true ? 'Markdown' : parseMode === false ? undefined : parseMode;
  const extra = { ...(mode ? { parse_mode: mode } : {}), ...keyboard };
  try {
    await ctx.editMessageText(text, extra);
  } catch (error) {
    // The same screen is already showing (a repeated tap): nothing to do.
    if (/message is not modified/i.test(String((error as Error | undefined)?.message))) return;
    // Too old or otherwise not editable: send it as a new message instead.
    await ctx.reply(text, extra);
  }
}

/** Registers the command list and puts an "Open" app button beside the message box. */
export async function syncBotMenu(telegram: Telegraf<Ctx>['telegram']): Promise<void> {
  try {
    await telegram.setMyCommands(tr('en').commands);
    await telegram.setMyCommands(tr('am').commands, { language_code: 'am' });
    // Keep a menu button someone set up in BotFather; replace only the default one.
    const current = await telegram.getChatMenuButton();
    if (current.type !== 'web_app') {
      await telegram.setChatMenuButton({
        menuButton: { type: 'web_app', text: 'Open', web_app: { url: miniAppUrl() } },
      });
    }
  } catch (error) {
    console.warn(`[bot] Could not update the command list or menu button: ${(error as Error).message}`);
  }
}

export interface BotOptions {
  /**
   * Where each chat's progress is kept between updates. Defaults to this process's memory, which suits one
   * long-running bot; the webhook passes the database, because each update may run on a different server.
   */
  storage?: BotStorage<SessionData>;
  onConfessionPublished?: (confession: PublishedBotConfession) => void | Promise<void>;
  /** Called with each confession that waits for an admin's approval (Auto-post is off). */
  onConfessionSubmitted?: (confessionId: string) => void | Promise<void>;
  /**
   * Called with each comment posted in the bot chat, to tell the confessor or the writer of the comment
   * answered. Without it, the bot tells the confessor about a top-level comment itself.
   */
  onCommentPosted?: (commentId: string) => void | Promise<void>;
  /** Called when an admin taps 🗑 Remove on a comment media alert in Telegram. */
  onRemoveCommentMedia?: (commentId: string, staffTelegramId: number) => Promise<'removed' | 'already_removed' | 'not_found'>;
  /** Called when an admin approves, rejects, or requests revision from a Telegram alert. */
  onConfessionDecision?: (decision: ConfessionDecisionEvent) => void | Promise<void>;
}

export type ConfessionDecisionEvent = {
  confessionId: string;
  action: 'publish' | 'reject' | 'revise';
  number: number | null;
  reason?: string | null;
  content: string;
  categoryEn: string | null;
  categoryAm: string | null;
  authorTelegramId: bigint | null;
  authorLanguage: string | null;
};

export type PublishedBotConfession = {
  confessionId: string;
  number: number;
  content: string;
  categoryEn: string | null;
  categoryAm: string | null;
  authorTelegramId: bigint;
};

const REJECT_REASONS = [
  'Identifies someone',
  'Harmful or abusive',
  'Spam or advertising',
  'Off-topic',
  'Duplicate submission',
] as const;

const CONFESSION_NUMBER_LOCK = 0x4442555345435245n;

async function assignNextConfessionNumber(tx: {
  $executeRaw?: typeof prisma.$executeRaw;
  confession: Pick<typeof prisma.confession, 'aggregate'>;
}): Promise<number> {
  if (typeof tx.$executeRaw === 'function') {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CONFESSION_NUMBER_LOCK})`;
  }
  const latest = await tx.confession.aggregate({
    where: { confessionNumber: { not: null } },
    _max: { confessionNumber: true },
  });
  return (latest._max.confessionNumber ?? 0) + 1;
}

export async function notifyPollingSubscribers(
  token: string,
  confession: PublishedBotConfession,
): Promise<void> {
  try {
    const users = await prisma.user.findMany({
      where: { telegramId: { gt: 0n } },
      select: { telegramId: true, language: true },
    });
    const audience = users.filter((user) => user.telegramId !== confession.authorTelegramId);
    if (audience.length === 0) return;

    const postUrl = new URL(process.env.MINIAPP_URL?.trim() || DEFAULT_MINIAPP_URL);
    postUrl.searchParams.set('post', String(confession.number));
    const number = `#${confession.number}`;
    const excerpt = confession.content.trim().slice(0, 700);

    for (let index = 0; index < audience.length; index += 1) {
      const user = audience[index]!;
      const text = user.language === 'am'
        ? `📰 አዲስ ምስጢር ${number}\n\n${excerpt}${confession.content.length > 700 ? '…' : ''}\n\nበመተግበሪያው ውስጥ ይክፈቱ፦ ${postUrl}`
        : `📰 New confession ${number}\n\n${excerpt}${confession.content.length > 700 ? '…' : ''}\n\nOpen in the app: ${postUrl}`;

      try {
        const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            chat_id: String(user.telegramId),
            text,
            disable_web_page_preview: true,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          console.warn(`[bot] Telegram refused a publication alert for user ${String(user.telegramId)} (${response.status})`);
        }
      } catch (error) {
        console.warn(`[bot] Could not send a publication alert to user ${String(user.telegramId)}: ${(error as Error).message}`);
      }

      if (index + 1 < audience.length) await new Promise((resolve) => setTimeout(resolve, 50));
    }
  } catch (error) {
    console.warn(`[bot] Could not notify subscribers about ${confessionTag(confession.number, 'en')}: ${(error as Error).message}`);
  }
}

export function createBot(token: string, options: BotOptions = {}): Telegraf<Ctx> {
  const storage = options.storage ?? memoryStorage<SessionData>();
  const bot = new Telegraf<Ctx>(token);

  bot.use(session({ store: storage.sessions, defaultSession: () => ({}) }));

  // Without this, Telegraf rethrows and one failed Telegram call (say, answering a tap that
  // arrived while the bot was restarting) stops the bot until someone restarts it.
  bot.catch((error, ctx) => {
    console.error(`[bot] Failed to handle update ${ctx.update.update_id}: ${(error as Error).message}`);
  });

  /** Review messages this server is submitting right now (key: chat:message), for the "Sending…" toast. */
  const submitting = new Set<string>();

  async function userLanguage(ctx: Ctx): Promise<Lang> {
    const existing = await prisma.user.findUnique({ where: { telegramId: ctx.from?.id ?? 0 } });
    return existing?.language === 'am' ? 'am' : 'en';
  }

  function welcomeText(ctx: Ctx, lang: Lang): string {
    return tr(lang).welcome(anonymousNameFor(ctx.from?.id ?? 0));
  }

  async function staffAccess(ctx: Ctx) {
    return getBotStaffAccess(ctx.from?.id);
  }

  async function showWelcome(ctx: Ctx, lang: Lang) {
    const access = await staffAccess(ctx);
    await ctx.reply(welcomeText(ctx, lang), { parse_mode: 'Markdown', ...await mainMenu(lang, access.isStaff) });
  }

  async function startWriting(ctx: Ctx, lang: Lang) {
    ctx.session.reply = undefined;
    ctx.session.addBotAdmin = undefined;
    ctx.session.submit = { language: lang };
    await ctx.reply(tr(lang).submitPrompt, Markup.forceReply().placeholder(tr(lang).placeholders.confession));
  }

  const inviteStore = storage.sessions as unknown as SessionStore<AdminInvitePayload>;

  function alertSummaryIcons(alerts: BotAdminAlerts): string {
    const parts: string[] = [];
    if (alerts.confessions) parts.push('📝');
    if (alerts.reports) parts.push('🚩');
    if (alerts.commentMedia) parts.push('📷');
    return parts.length > 0 ? parts.join('') : '🔕';
  }

  function formatDisplayName(from: { first_name?: string; last_name?: string; username?: string; id: number | string }): string {
    const full = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
    if (full) return full.slice(0, 64);
    if (from.username) return `@${from.username}`.slice(0, 64);
    return `Admin ${from.id}`;
  }

  async function renderBotAdminsList(callerRole: ResolvedBotStaffRole) {
    const envIds = callerRole === 'root' ? adminTelegramIds() : [];
    const config = await readBotAdmins();
    const visibleAdmins = callerRole === 'root'
      ? config.admins
      : config.admins.filter((admin) => !isOwnerTelegramId(admin.telegramId));
    const activeCount = resolveBotAlertRecipients(envIds, { ...config, admins: visibleAdmins }).length;

    const lines: string[] = [
      '👑 <b>Bot Admins &amp; Support Team</b>',
      `<i>${activeCount} active ${activeCount === 1 ? 'admin' : 'admins'} receiving Telegram alerts</i>`,
      '',
      `<b>Added bot admins (${visibleAdmins.length}/${BOT_ADMIN_MAX})</b>`,
    ];
    if (visibleAdmins.length === 0) {
      lines.push('· <i>No added bot admins yet. Tap “Add bot admin” or create an invite link below.</i>');
    } else {
      for (const admin of visibleAdmins) {
        const statusDot = admin.isActive ? '🟢' : '⏸';
        const roleWord = admin.role === 'admin' ? 'Admin' : 'Moderator';
        const handle = admin.username ? ` (@${escapeHtml(admin.username)})` : '';
        lines.push(
          `· ${statusDot} <b>${escapeHtml(admin.label)}</b>${handle} · <code>${escapeHtml(admin.telegramId)}</code> · ${roleWord} · ${alertSummaryIcons(admin.alerts)}`,
        );
      }
    }

    const rows: ReturnType<typeof Markup.button.callback>[][] = [
      [
        Markup.button.callback('➕ Add bot admin', 'admins:add'),
        Markup.button.callback('🔗 Invite link', 'admins:invite'),
      ],
    ];
    for (const admin of visibleAdmins.slice(0, 20)) {
      const canManage = callerRole === 'root' || admin.role === 'moderator';
      if (!canManage) continue;
      const dot = admin.isActive ? '🟢' : '⏸';
      const roleIcon = admin.role === 'admin' ? '👑' : '🛡️';
      const shortLabel = Array.from(admin.label).slice(0, 18).join('');
      rows.push([
        Markup.button.callback(`${dot} ${roleIcon} ${shortLabel}`, `admins:view:${admin.telegramId}`),
      ]);
    }
    rows.push([
      Markup.button.callback('🔔 My alerts', 'admins:myalerts'),
      Markup.button.callback('◀️ Back to console', 'admin'),
    ]);

    return { text: lines.join('\n'), keyboard: Markup.inlineKeyboard(rows) };
  }

  function renderBotAdminDetail(callerRole: ResolvedBotStaffRole, admin: BotAdminRecord) {
    const roleLabel = admin.role === 'admin' ? '👑 Bot Admin' : '🛡️ Support Moderator';
    const statusLabel = admin.isActive ? '🟢 Active' : '⏸ Paused';
    const lines = [
      `<b>${escapeHtml(admin.label)}</b>`,
      admin.username ? `@${escapeHtml(admin.username)} · <code>${escapeHtml(admin.telegramId)}</code>` : `ID: <code>${escapeHtml(admin.telegramId)}</code>`,
      '',
      `<b>Role:</b> ${roleLabel}`,
      `<b>Status:</b> ${statusLabel}`,
      `<b>Alerts:</b> 📝 Confessions ${admin.alerts.confessions ? 'On' : 'Off'} · 🚩 Reports ${admin.alerts.reports ? 'On' : 'Off'} · 📷 Media ${admin.alerts.commentMedia ? 'On' : 'Off'}`,
      callerRole === 'root' && admin.addedBy && admin.addedBy !== 'Bot System'
        ? `<b>Added by:</b> ${escapeHtml(admin.addedBy)}`
        : '',
    ].filter(Boolean);

    const rows: ReturnType<typeof Markup.button.callback>[][] = [
      [
        Markup.button.callback(admin.isActive ? '⏸ Pause admin' : '▶️ Activate admin', `admins:toggle:${admin.telegramId}`),
        ...(callerRole === 'root'
          ? [Markup.button.callback(admin.role === 'admin' ? '🛡️ Set Moderator' : '👑 Set Admin', `admins:role:${admin.telegramId}`)]
          : []),
      ],
      [
        Markup.button.callback(`📝 Confessions: ${admin.alerts.confessions ? 'On' : 'Off'}`, `admins:alert:${admin.telegramId}:confessions`),
        Markup.button.callback(`🚩 Reports: ${admin.alerts.reports ? 'On' : 'Off'}`, `admins:alert:${admin.telegramId}:reports`),
      ],
      [
        Markup.button.callback(`📷 Comment media: ${admin.alerts.commentMedia ? 'On' : 'Off'}`, `admins:alert:${admin.telegramId}:commentMedia`),
      ],
      [
        Markup.button.callback('🔔 Send test alert', `admins:test:${admin.telegramId}`),
      ],
      [
        Markup.button.callback('🗑 Remove admin', `admins:remove:${admin.telegramId}`),
        Markup.button.callback('◀️ All admins', 'admins:list'),
      ],
    ];
    return { text: lines.join('\n'), keyboard: Markup.inlineKeyboard(rows) };
  }

  function renderMyAlerts(access: Awaited<ReturnType<typeof staffAccess>>) {
    if (access.role === 'root') {
      return {
        text: [
          '🔔 <b>My Bot Alerts</b>',
          '',
          '<b>Role:</b> 🔒 Root Admin (server configuration)',
          'Root admins always receive all confession, report, and comment-media alerts.',
        ].join('\n'),
        keyboard: Markup.inlineKeyboard([[Markup.button.callback('◀️ Back to console', 'admin')]]),
      };
    }
    const admin = access.record!;
    const lines = [
      '🔔 <b>My Bot Alerts</b>',
      '',
      `<b>Role:</b> ${admin.role === 'admin' ? '👑 Bot Admin' : '🛡️ Support Moderator'}`,
      `<b>New confessions:</b> ${admin.alerts.confessions ? '🟢 On' : '🔕 Off'}`,
      `<b>Open reports:</b> ${admin.alerts.reports ? '🟢 On' : '🔕 Off'}`,
      `<b>Photo &amp; voice comments:</b> ${admin.alerts.commentMedia ? '🟢 On' : '🔕 Off'}`,
    ];
    const keyboard = Markup.inlineKeyboard([
      [
        Markup.button.callback(`📝 Confessions: ${admin.alerts.confessions ? 'On' : 'Off'}`, 'admins:myalert:confessions'),
        Markup.button.callback(`🚩 Reports: ${admin.alerts.reports ? 'On' : 'Off'}`, 'admins:myalert:reports'),
      ],
      [Markup.button.callback(`📷 Comment media: ${admin.alerts.commentMedia ? 'On' : 'Off'}`, 'admins:myalert:commentMedia')],
      [Markup.button.callback('◀️ Back to console', 'admin')],
    ]);
    return { text: lines.join('\n'), keyboard };
  }

  async function saveNewBotAdmin(input: {
    telegramId: string;
    label: string;
    username: string | null;
    role: BotAdminRole;
    addedBy: string;
  }) {
    type SaveOutcome =
      | { status: 'created' | 'updated'; record: BotAdminRecord }
      | { status: 'limit_reached' };
    return mutateBotAdmins<SaveOutcome>((current) => {
      const existingIndex = current.admins.findIndex((item) => item.telegramId === input.telegramId);
      if (existingIndex !== -1) {
        const existing = current.admins[existingIndex]!;
        const updated: BotAdminRecord = {
          ...existing,
          label: input.label || existing.label,
          username: input.username ?? existing.username,
          role: input.role,
          isActive: true,
        };
        return {
          next: { admins: current.admins.map((item, idx) => (idx === existingIndex ? updated : item)) },
          auditAction: 'update_bot_admin',
          auditEntityId: input.telegramId,
          result: { status: 'updated' as const, record: updated },
        };
      }
      if (current.admins.length >= BOT_ADMIN_MAX) {
        return { result: { status: 'limit_reached' as const } };
      }
      const created: BotAdminRecord = {
        telegramId: input.telegramId,
        label: input.label,
        username: input.username,
        role: input.role,
        isActive: true,
        alerts: { confessions: true, reports: true, commentMedia: true },
        addedBy: input.addedBy,
        addedAt: new Date().toISOString(),
      };
      return {
        next: { admins: [...current.admins, created] },
        auditAction: 'create_bot_admin',
        auditEntityId: input.telegramId,
        result: { status: 'created' as const, record: created },
      };
    });
  }

  async function resolveCandidateFromMessage(ctx: Ctx, rawText?: string): Promise<
    | { ok: true; telegramId: string; label: string; username: string | null }
    | { ok: false; message: string }
  > {
    const msg = ctx.message as Record<string, any> | undefined;
    const forwardedUser = msg?.forward_from ?? (msg?.forward_origin?.type === 'user' ? msg.forward_origin.sender_user : undefined);
    if (forwardedUser && typeof forwardedUser.id === 'number') {
      if (forwardedUser.is_bot) {
        return { ok: false, message: 'Bots cannot be added as admins. Send a human user ID or @username instead.' };
      }
      const telegramId = normalizeTelegramId(forwardedUser.id);
      if (!telegramId) return { ok: false, message: 'Could not read a valid Telegram ID from that forwarded message.' };
      return {
        ok: true,
        telegramId,
        label: formatDisplayName(forwardedUser),
        username: normalizeTelegramUsername(forwardedUser.username),
      };
    }
    if (msg?.forward_origin?.type === 'hidden_user') {
      return {
        ok: false,
        message: 'That user hides their forwarded account ID in Telegram privacy settings. Send their numeric Telegram ID or share a 🔗 Invite link instead.',
      };
    }
    if (msg?.contact && typeof msg.contact.user_id === 'number') {
      const telegramId = normalizeTelegramId(msg.contact.user_id);
      if (!telegramId) return { ok: false, message: 'That contact is not linked to a Telegram account.' };
      return {
        ok: true,
        telegramId,
        label: formatDisplayName({
          id: telegramId,
          first_name: msg.contact.first_name,
          last_name: msg.contact.last_name,
        }),
        username: null,
      };
    }

    const trimmed = (rawText ?? '').trim();
    if (!trimmed) {
      return { ok: false, message: 'Send a numeric Telegram ID, a @username, or forward a message from the person you want to add.' };
    }

    const numeric = normalizeTelegramId(trimmed);
    if (numeric) {
      let username: string | null = null;
      let label = '';
      const existing = await prisma.user.findUnique({
        where: { telegramId: BigInt(numeric) },
        select: { telegramUsername: true, telegramFirstName: true, telegramLastName: true },
      }).catch(() => null);
      if (existing) {
        username = normalizeTelegramUsername(existing.telegramUsername);
        label = [existing.telegramFirstName, existing.telegramLastName].filter(Boolean).join(' ').trim();
      }
      if (!label || !username) {
        const chat = await ctx.telegram.getChat(numeric).catch(() => null) as
          | { type?: string; first_name?: string; last_name?: string; username?: string }
          | null;
        if (chat && chat.type === 'private') {
          username = username ?? normalizeTelegramUsername(chat.username);
          if (!label) {
            label = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim();
          }
        }
      }
      return {
        ok: true,
        telegramId: numeric,
        label: label || (username ? `@${username}` : `Admin ${numeric}`),
        username,
      };
    }

    const uname = normalizeTelegramUsername(trimmed);
    if (uname) {
      const user = await prisma.user.findFirst({
        where: { telegramId: { gt: 0n }, telegramUsername: { equals: uname, mode: 'insensitive' } },
        select: { telegramId: true, telegramUsername: true, telegramFirstName: true, telegramLastName: true },
      }).catch(() => null);
      if (!user) {
        return {
          ok: false,
          message: `No user with @${uname} has opened the bot yet. Send their numeric Telegram ID or create a 🔗 Invite link instead.`,
        };
      }
      const telegramId = String(user.telegramId);
      const resolvedUname = normalizeTelegramUsername(user.telegramUsername) ?? uname;
      const label = [user.telegramFirstName, user.telegramLastName].filter(Boolean).join(' ').trim() || `@${resolvedUname}`;
      return { ok: true, telegramId, label, username: resolvedUname };
    }

    return { ok: false, message: 'Enter a valid numeric Telegram ID (e.g. 123456789) or @username.' };
  }

  async function handleAdminCandidate(ctx: Ctx, rawText?: string) {
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      ctx.session.addBotAdmin = undefined;
      return;
    }

    const candidate = await resolveCandidateFromMessage(ctx, rawText);
    if (!candidate.ok) {
      await ctx.reply(
        `⚠️ ${candidate.message}\n\nTry again or send /cancel to stop.`,
        Markup.inlineKeyboard([
          [Markup.button.callback('🔗 Create invite link instead', 'admins:invite')],
          [Markup.button.callback('✖️ Cancel', 'admins:cancel')],
        ]),
      );
      return;
    }

    if (access.envIds.includes(candidate.telegramId)) {
      ctx.session.addBotAdmin = undefined;
      await ctx.reply(
        access.role === 'root'
          ? `🔒 <code>${escapeHtml(candidate.telegramId)}</code> is already a Root Admin in the server environment.`
          : '⚠️ That Telegram account cannot be added as a bot admin.',
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([[Markup.button.callback('👑 Bot admins', 'admins:list')]]),
        },
      );
      return;
    }

    const existing = access.config.admins.find((item) => item.telegramId === candidate.telegramId);
    if (existing) {
      ctx.session.addBotAdmin = undefined;
      if (isOwnerTelegramId(existing.telegramId) && access.role !== 'root') {
        await ctx.reply(
          '⚠️ That Telegram account cannot be added as a bot admin.',
          {
            parse_mode: 'HTML',
            ...Markup.inlineKeyboard([[Markup.button.callback('👑 Bot admins', 'admins:list')]]),
          },
        );
        return;
      }
      const canManage = access.role === 'root' || existing.role === 'moderator';
      await ctx.reply(
        `ℹ️ <b>${escapeHtml(existing.label)}</b> (<code>${escapeHtml(existing.telegramId)}</code>) is already listed as <b>${existing.role === 'admin' ? 'Admin' : 'Moderator'}</b>.`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            ...(canManage ? [[Markup.button.callback('⚙️ Manage this admin', `admins:view:${existing.telegramId}`)]] : []),
            [Markup.button.callback('👑 Bot admins', 'admins:list')],
          ]),
        },
      );
      return;
    }

    ctx.session.addBotAdmin = {
      step: 'await_role',
      target: {
        telegramId: candidate.telegramId,
        label: candidate.label,
        username: candidate.username,
      },
    };

    const roleButtons = access.role === 'root'
      ? [
          Markup.button.callback('👑 Add as Admin', 'admins:confirm:admin'),
          Markup.button.callback('🛡️ Add as Moderator', 'admins:confirm:moderator'),
        ]
      : [Markup.button.callback('🛡️ Add as Moderator', 'admins:confirm:moderator')];

    await ctx.reply(
      [
        '👤 <b>Confirm new bot admin</b>',
        '',
        `<b>Name:</b> ${escapeHtml(candidate.label)}`,
        candidate.username ? `<b>Username:</b> @${escapeHtml(candidate.username)}` : '',
        `<b>Telegram ID:</b> <code>${escapeHtml(candidate.telegramId)}</code>`,
        '',
        'Choose the access level to grant:',
      ].filter(Boolean).join('\n'),
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          roleButtons,
          [Markup.button.callback('✖️ Cancel', 'admins:cancel')],
        ]),
      },
    );
  }

  /** Publishes the confirmed draft. Returns true once a confession has been created. */
  async function submitDraft(ctx: Ctx, slugFromButton: string | undefined): Promise<boolean> {
    const state = ctx.session.submit;
    const lang = state?.language ?? await userLanguage(ctx);
    // Prefer what the tapped message shows over the session, so an older preview can't publish a newer draft.
    const content = repliedDraft(ctx) ?? state?.content;
    const slug = slugFromButton ?? state?.categorySlug;
    await ack(ctx);

    if (!content || content.length < MIN_LEN || !slug) {
      await show(ctx, tr(lang).sessionExpired, restartKeyboard(lang));
      return false;
    }

    const user = await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: {},
      create: { telegramId: ctx.from?.id ?? 0, language: lang },
    });
    if (user.isBanned) {
      ctx.session.submit = undefined;
      await show(ctx, tr(lang).notAllowed, Markup.inlineKeyboard([]));
      return false;
    }

    const category = slug === 'skip'
      ? null
      : await prisma.category.findUnique({ where: { slug } });
    if (slug !== 'skip' && !category) {
      ctx.session.submit = undefined;
      await show(ctx, tr(lang).sessionExpired, restartKeyboard(lang));
      return false;
    }

    const fields = { content, language: lang, authorId: user.id, categoryId: category?.id ?? null };
    // Read now, not when the review was shown: an admin may have switched Auto-post since.
    const autoPublish = await readAutoPublish();
    let created: { confession: { id: string }; number: number | null };
    try {
      created = autoPublish
        ? await createPublishedConfession(fields)
        : { ...(await createPendingConfession(fields)), number: null };
    } catch (error) {
      const limit = postingLimitOf(error);
      if (!limit) throw error;
      // The review keeps its button and the draft stays, so a later tap can still send it.
      const b = tr(lang).buttons;
      await ctx.reply(tr(lang).postingLimit(limit, autoPublish ? b.submit : b.submitForReview));
      return false;
    }
    const { confession, number } = created;
    ctx.session.submit = undefined;

    if (number === null) {
      // Auto-post is off: admins get the full alert, and the author hears back once one of them decides.
      if (options.onConfessionSubmitted) {
        try {
          await options.onConfessionSubmitted(confession.id);
        } catch (error) {
          console.warn(`[bot] Could not alert admins about a confession waiting for review: ${(error as Error).message}`);
        }
      }
      await show(ctx, tr(lang).received(confession.id.slice(0, 8).toUpperCase()), submittedKeyboard(lang, null), true);
      return true;
    }

    if (options.onConfessionPublished) {
      try {
        await options.onConfessionPublished({
          confessionId: confession.id,
          number,
          content,
          categoryEn: category?.nameEn ?? null,
          categoryAm: category?.nameAm ?? null,
          authorTelegramId: BigInt(ctx.from?.id ?? 0),
        });
      } catch (error) {
        console.warn(`[bot] Could not announce a newly published confession: ${(error as Error).message}`);
      }
    }

    await show(ctx, tr(lang).published(confessionTag(number, lang)), submittedKeyboard(lang, number), true);
    return true;
  }

  bot.start(async (ctx) => {
    if (!ctx.from) return;
    const user = await prisma.user.upsert({
      where: { telegramId: ctx.from.id },
      update: {},
      // A new student starts in Amharic when their Telegram app is in Amharic.
      create: { telegramId: ctx.from.id, language: ctx.from.language_code?.startsWith('am') ? 'am' : 'en' },
    });
    const lang = user.language === 'am' ? 'am' : 'en';

    const startPayload = ('startPayload' in ctx && typeof ctx.startPayload === 'string' ? ctx.startPayload : '')
      || (ctx.message && 'text' in ctx.message ? ctx.message.text.trim().split(/\s+/)[1] ?? '' : '');
    if (startPayload.startsWith('adm_')) {
      const token = startPayload.slice(4).trim();
      const invite = token ? await inviteStore.get(`admin-invite:${token}`) : undefined;
      if (!invite || (invite.role !== 'admin' && invite.role !== 'moderator')) {
        await ctx.reply('⚠️ This admin invite link is invalid or has expired. Ask a Bot Admin for a new one.');
        await showWelcome(ctx, lang);
        return;
      }
      const claimed = await storage.claim(`invite:${token}`, 24 * 60 * 60 * 1000);
      if (!claimed) {
        await ctx.reply('⚠️ This admin invite link has already been used.');
        await showWelcome(ctx, lang);
        return;
      }

      const myId = normalizeTelegramId(ctx.from.id);
      const currentAccess = await staffAccess(ctx);
      await inviteStore.delete(`admin-invite:${token}`).catch(() => undefined);

      if (currentAccess.role === 'root') {
        await ctx.reply('🔒 You are already a Root Admin on this bot.');
        const staff = await staffConsole(false, 'root');
        await ctx.reply(staff.text, { parse_mode: 'Markdown', ...staff.keyboard });
        return;
      }
      if (!myId) {
        await showWelcome(ctx, lang);
        return;
      }

      const displayName = formatDisplayName(ctx.from);
      const uname = normalizeTelegramUsername(ctx.from.username);
      const saved = await saveNewBotAdmin({
        telegramId: myId,
        label: invite.label?.trim() || displayName,
        username: uname,
        role: invite.role,
        addedBy: invite.createdBy ?? 'invite',
      });
      if (saved.status === 'limit_reached') {
        await ctx.reply('⚠️ The maximum number of bot admins has been reached. Contact an administrator.');
        await showWelcome(ctx, lang);
        return;
      }

      const roleWord = saved.record.role === 'admin' ? 'Bot Admin' : 'Support Moderator';
      if (invite.createdByTelegramId && invite.createdByTelegramId !== myId) {
        await ctx.telegram.sendMessage(
          invite.createdByTelegramId,
          `✅ <b>${escapeHtml(displayName)}</b>${uname ? ` (@${escapeHtml(uname)})` : ''} accepted your invite and is now a <b>${roleWord}</b>.`,
          { parse_mode: 'HTML' },
        ).catch(() => undefined);
      }

      await ctx.reply(
        `✅ <b>Welcome to the DBU Secret staff team!</b>\n\nYou now have <b>${roleWord}</b> access and will receive moderation alerts here. Use /admin anytime to open the Staff Console.`,
        { parse_mode: 'HTML' },
      );
      const staff = await staffConsole(false, saved.record.role);
      await ctx.reply(staff.text, { parse_mode: 'Markdown', ...staff.keyboard });
      return;
    }

    await showWelcome(ctx, lang);
  });

  bot.command('menu', async (ctx) => {
    ctx.session.addBotAdmin = undefined;
    const lang = await userLanguage(ctx);
    await showWelcome(ctx, lang);
  });

  bot.command('admin', async (ctx) => {
    ctx.session.addBotAdmin = undefined;
    const access = await staffAccess(ctx);
    if (!access.isStaff || !access.role) {
      // Not staff: answer as for any other unknown command.
      const lang = await userLanguage(ctx);
      await ctx.reply(tr(lang).help, { parse_mode: 'Markdown', ...infoKeyboard(lang, 'command') });
      return;
    }
    const staff = await staffConsole(false, access.role);
    await ctx.reply(staff.text, { parse_mode: 'Markdown', ...staff.keyboard });
  });

  bot.command('admins', async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || !access.role) {
      const lang = await userLanguage(ctx);
      await ctx.reply(tr(lang).help, { parse_mode: 'Markdown', ...infoKeyboard(lang, 'command') });
      return;
    }
    if (access.role !== 'root' && access.role !== 'admin') {
      const screen = renderMyAlerts(access);
      await ctx.reply(screen.text, { parse_mode: 'HTML', ...screen.keyboard });
      return;
    }
    const screen = await renderBotAdminsList(access.role);
    await ctx.reply(screen.text, { parse_mode: 'HTML', ...screen.keyboard });
  });

  bot.command('addadmin', async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      const lang = await userLanguage(ctx);
      await ctx.reply(tr(lang).help, { parse_mode: 'Markdown', ...infoKeyboard(lang, 'command') });
      return;
    }
    ctx.session.submit = undefined;
    ctx.session.reply = undefined;
    ctx.session.addBotAdmin = { step: 'await_target' };
    const quickInviteRow = access.role === 'root'
      ? [
          Markup.button.callback('🔗 1-Tap Invite (Admin)', 'admins:invite:admin'),
          Markup.button.callback('🔗 1-Tap Invite (Mod)', 'admins:invite:moderator'),
        ]
      : [Markup.button.callback('🔗 1-Tap Invite (Moderator)', 'admins:invite:moderator')];
    await ctx.reply(
      [
        '➕ <b>Add a Bot Admin</b>',
        '',
        'Send one of the following:',
        '• Their numeric <b>Telegram ID</b> (e.g. <code>123456789</code>)',
        '• Their <b>@username</b> (if they have already opened this bot)',
        '• Or <b>forward any message</b> / share a <b>contact</b> from them here',
        '',
        '<i>Or tap a 1-Tap Invite button below if you don’t know their ID.</i>',
      ].join('\n'),
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          quickInviteRow,
          [Markup.button.callback('✖️ Cancel', 'admins:cancel')],
        ]),
      },
    );
  });

  bot.action('admin', async (ctx) => {
    await ack(ctx);
    ctx.session.addBotAdmin = undefined;
    const access = await staffAccess(ctx);
    if (!access.isStaff || !access.role) return;
    const staff = await staffConsole(true, access.role);
    await show(ctx, staff.text, staff.keyboard, true);
  });

  bot.action('admins:list', async (ctx) => {
    await ack(ctx);
    const access = await staffAccess(ctx);
    if (!access.isStaff || !access.role) return;
    if (access.role !== 'root' && access.role !== 'admin') {
      const screen = renderMyAlerts(access);
      await show(ctx, screen.text, screen.keyboard, 'HTML');
      return;
    }
    const screen = await renderBotAdminsList(access.role);
    await show(ctx, screen.text, screen.keyboard, 'HTML');
  });

  bot.action('admins:add', async (ctx) => {
    await ack(ctx);
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) return;
    ctx.session.submit = undefined;
    ctx.session.reply = undefined;
    ctx.session.addBotAdmin = { step: 'await_target' };
    const quickInviteRow = access.role === 'root'
      ? [
          Markup.button.callback('🔗 1-Tap Invite (Admin)', 'admins:invite:admin'),
          Markup.button.callback('🔗 1-Tap Invite (Mod)', 'admins:invite:moderator'),
        ]
      : [Markup.button.callback('🔗 1-Tap Invite (Moderator)', 'admins:invite:moderator')];
    await ctx.reply(
      [
        '➕ <b>Add a Bot Admin</b>',
        '',
        'Send one of the following:',
        '• Their numeric <b>Telegram ID</b> (e.g. <code>123456789</code>)',
        '• Their <b>@username</b> (if they have already opened this bot)',
        '• Or <b>forward any message</b> / share a <b>contact</b> from them here',
        '',
        '<i>Or tap a 1-Tap Invite button below if you don’t know their ID.</i>',
      ].join('\n'),
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          quickInviteRow,
          [Markup.button.callback('✖️ Cancel', 'admins:cancel')],
        ]),
      },
    );
  });

  bot.action('admins:cancel', async (ctx) => {
    await ack(ctx, 'Cancelled');
    ctx.session.addBotAdmin = undefined;
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) return;
    const screen = await renderBotAdminsList(access.role);
    await show(ctx, screen.text, screen.keyboard, 'HTML');
  });

  bot.action(/^admins:confirm:(admin|moderator)$/, async (ctx) => {
    const requestedRole = ctx.match[1] as BotAdminRole;
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    if (requestedRole === 'admin' && access.role !== 'root') {
      await ack(ctx, 'Only super admins can grant full Admin access.', true);
      return;
    }
    const pending = ctx.session.addBotAdmin;
    if (!pending || pending.step !== 'await_role' || !pending.target) {
      await ack(ctx, 'This add-admin prompt expired.', true);
      const screen = await renderBotAdminsList(access.role);
      await show(ctx, screen.text, screen.keyboard, 'HTML');
      return;
    }

    const addedBy = access.role === 'root'
      ? 'Bot System'
      : ctx.from ? formatDisplayName(ctx.from) : 'admin';
    const saved = await saveNewBotAdmin({
      telegramId: pending.target.telegramId,
      label: pending.target.label,
      username: pending.target.username,
      role: requestedRole,
      addedBy,
    });
    ctx.session.addBotAdmin = undefined;

    if (saved.status === 'limit_reached') {
      await ack(ctx, `Limit of ${BOT_ADMIN_MAX} bot admins reached.`, true);
      return;
    }

    await ack(ctx, 'Bot admin added');
    const roleWord = requestedRole === 'admin' ? 'Bot Admin' : 'Support Moderator';
    let notified = false;
    try {
      await ctx.telegram.sendMessage(
        saved.record.telegramId,
        `🛡️ <b>You have been added as a ${roleWord}</b> on DBU Secret by ${escapeHtml(addedBy)}.\n\nSend /admin or tap the button below to open the Staff Console.`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([[Markup.button.callback('🛡️ Open Staff console', 'admin')]]),
        },
      );
      notified = true;
    } catch {
      notified = false;
    }

    await show(
      ctx,
      [
        `✅ <b>${escapeHtml(saved.record.label)}</b> added as <b>${roleWord}</b>`,
        `ID: <code>${escapeHtml(saved.record.telegramId)}</code>`,
        notified
          ? '📩 A welcome message was sent to them in Telegram.'
          : 'ℹ️ They have not started the bot yet — tell them to press Start in the bot to receive alerts.',
      ].join('\n'),
      Markup.inlineKeyboard([
        [
          Markup.button.callback('⚙️ Configure alerts', `admins:view:${saved.record.telegramId}`),
          Markup.button.callback('👑 All bot admins', 'admins:list'),
        ],
      ]),
      'HTML',
    );
  });

  bot.action('admins:invite', async (ctx) => {
    await ack(ctx);
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) return;
    const buttons = access.role === 'root'
      ? [
          [Markup.button.callback('👑 Invite as Bot Admin', 'admins:invite:admin')],
          [Markup.button.callback('🛡️ Invite as Support Moderator', 'admins:invite:moderator')],
        ]
      : [[Markup.button.callback('🛡️ Invite as Support Moderator', 'admins:invite:moderator')]];
    buttons.push([Markup.button.callback('◀️ Back', 'admins:list')]);

    await show(
      ctx,
      [
        '🔗 <b>Create a One-Time Admin Invite Link</b>',
        '',
        'Share the generated link with the person you want to add. As soon as they open it and tap Start, they will be added automatically with their Telegram account.',
        '',
        'Choose the role for this invite:',
      ].join('\n'),
      Markup.inlineKeyboard(buttons),
      'HTML',
    );
  });

  bot.action(/^admins:invite:(admin|moderator)$/, async (ctx) => {
    const role = ctx.match[1] as BotAdminRole;
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    if (role === 'admin' && access.role !== 'root') {
      await ack(ctx, 'Only super admins can create Admin invites.', true);
      return;
    }

    const token = randomBytes(16).toString('base64url');
    const createdBy = access.role === 'root'
      ? 'Bot System'
      : ctx.from ? formatDisplayName(ctx.from) : 'admin';
    await inviteStore.set(`admin-invite:${token}`, {
      role,
      createdBy,
      createdByTelegramId: access.role === 'root' ? null : ctx.from ? String(ctx.from.id) : null,
      createdAt: new Date().toISOString(),
    });

    await ack(ctx, 'Invite link created');
    const link = `https://t.me/${botUsernameFrom(ctx)}?start=adm_${token}`;
    const roleWord = role === 'admin' ? '👑 Bot Admin' : '🛡️ Support Moderator';
    await show(
      ctx,
      [
        '🔗 <b>One-Time Invite Link Ready</b>',
        '',
        `<b>Role:</b> ${roleWord}`,
        '<b>Expires in:</b> 24 hours (single use)',
        '',
        `<code>${escapeHtml(link)}</code>`,
        '',
        'Forward or send this link to the new staff member. When they open it and tap <b>Start</b>, they will join automatically.',
      ].join('\n'),
      Markup.inlineKeyboard([
        [Markup.button.url('↗️ Test / Open link', link)],
        [Markup.button.callback('👑 Back to Bot admins', 'admins:list')],
      ]),
      'HTML',
    );
  });

  bot.action(/^admins:view:(\d{1,19})$/, async (ctx) => {
    await ack(ctx);
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) return;
    const targetId = ctx.match[1]!;
    const target = access.config.admins.find((item) => item.telegramId === targetId);
    if (!target) {
      const screen = await renderBotAdminsList(access.role);
      await show(ctx, screen.text, screen.keyboard, 'HTML');
      return;
    }
    if (access.role !== 'root' && (target.role === 'admin' || isOwnerTelegramId(target.telegramId))) {
      const screen = await renderBotAdminsList(access.role);
      await show(ctx, screen.text, screen.keyboard, 'HTML');
      return;
    }
    const detail = renderBotAdminDetail(access.role, target);
    await show(ctx, detail.text, detail.keyboard, 'HTML');
  });

  bot.action(/^admins:toggle:(\d{1,19})$/, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    const targetId = ctx.match[1]!;
    const updated = await mutateBotAdmins((current) => {
      const target = current.admins.find((item) => item.telegramId === targetId);
      if (!target || (access.role !== 'root' && (target.role === 'admin' || isOwnerTelegramId(target.telegramId)))) {
        return { result: null };
      }
      const nextItem: BotAdminRecord = { ...target, isActive: !target.isActive };
      return {
        next: { admins: current.admins.map((item) => (item.telegramId === targetId ? nextItem : item)) },
        auditAction: nextItem.isActive ? 'activate_bot_admin' : 'deactivate_bot_admin',
        auditEntityId: targetId,
        result: nextItem,
      };
    });
    if (!updated) {
      await ack(ctx, 'Not allowed or not found.', true);
      return;
    }
    await ack(ctx, updated.isActive ? 'Admin activated' : 'Admin paused');
    const detail = renderBotAdminDetail(access.role, updated);
    await show(ctx, detail.text, detail.keyboard, 'HTML');
  });

  bot.action(/^admins:role:(\d{1,19})$/, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || access.role !== 'root') {
      await ack(ctx, 'Root Admins only.', true);
      return;
    }
    const targetId = ctx.match[1]!;
    const updated = await mutateBotAdmins((current) => {
      const target = current.admins.find((item) => item.telegramId === targetId);
      if (!target) return { result: null };
      const nextRole: BotAdminRole = target.role === 'admin' ? 'moderator' : 'admin';
      const nextItem: BotAdminRecord = { ...target, role: nextRole };
      return {
        next: { admins: current.admins.map((item) => (item.telegramId === targetId ? nextItem : item)) },
        auditAction: 'update_bot_admin',
        auditEntityId: targetId,
        result: nextItem,
      };
    });
    if (!updated) {
      await ack(ctx, 'Admin not found.', true);
      return;
    }
    await ack(ctx, `Role set to ${updated.role}`);
    const detail = renderBotAdminDetail(access.role, updated);
    await show(ctx, detail.text, detail.keyboard, 'HTML');
  });

  bot.action(/^admins:alert:(\d{1,19}):(confessions|reports|commentMedia)$/, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    const targetId = ctx.match[1]!;
    const kind = ctx.match[2] as keyof BotAdminAlerts;
    const updated = await mutateBotAdmins((current) => {
      const target = current.admins.find((item) => item.telegramId === targetId);
      if (!target || (access.role !== 'root' && (target.role === 'admin' || isOwnerTelegramId(target.telegramId)))) {
        return { result: null };
      }
      const nextItem: BotAdminRecord = {
        ...target,
        alerts: { ...target.alerts, [kind]: !target.alerts[kind] },
      };
      return {
        next: { admins: current.admins.map((item) => (item.telegramId === targetId ? nextItem : item)) },
        auditAction: 'update_bot_admin',
        auditEntityId: targetId,
        result: nextItem,
      };
    });
    if (!updated) {
      await ack(ctx, 'Not allowed or not found.', true);
      return;
    }
    await ack(ctx, 'Alert preference updated');
    const detail = renderBotAdminDetail(access.role, updated);
    await show(ctx, detail.text, detail.keyboard, 'HTML');
  });

  bot.action(/^admins:remove:(\d{1,19})$/, async (ctx) => {
    await ack(ctx);
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) return;
    const targetId = ctx.match[1]!;
    const target = access.config.admins.find((item) => item.telegramId === targetId);
    if (!target || (access.role !== 'root' && (target.role === 'admin' || isOwnerTelegramId(target.telegramId)))) return;
    await show(
      ctx,
      `🗑 <b>Remove ${escapeHtml(target.label)}?</b>\n\nID: <code>${escapeHtml(target.telegramId)}</code>\nThey will immediately lose bot staff access and alerts.`,
      Markup.inlineKeyboard([
        [
          Markup.button.callback('✅ Yes, remove', `admins:remove_yes:${target.telegramId}`),
          Markup.button.callback('◀️ Cancel', `admins:view:${target.telegramId}`),
        ],
      ]),
      'HTML',
    );
  });

  bot.action(/^admins:remove_yes:(\d{1,19})$/, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    const targetId = ctx.match[1]!;
    const removed = await mutateBotAdmins((current) => {
      const target = current.admins.find((item) => item.telegramId === targetId);
      if (!target || (access.role !== 'root' && (target.role === 'admin' || isOwnerTelegramId(target.telegramId)))) {
        return { result: false };
      }
      return {
        next: { admins: current.admins.filter((item) => item.telegramId !== targetId) },
        auditAction: 'remove_bot_admin',
        auditEntityId: targetId,
        result: true,
      };
    });
    if (!removed) {
      await ack(ctx, 'Not allowed or already removed.', true);
      return;
    }
    await ack(ctx, 'Bot admin removed');
    const screen = await renderBotAdminsList(access.role);
    await show(ctx, screen.text, screen.keyboard, 'HTML');
  });

  bot.action('admins:myalerts', async (ctx) => {
    await ack(ctx);
    const access = await staffAccess(ctx);
    if (!access.isStaff || !access.role) return;
    const screen = renderMyAlerts(access);
    await show(ctx, screen.text, screen.keyboard, 'HTML');
  });

  bot.action(/^admins:myalert:(confessions|reports|commentMedia)$/, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || !access.role || access.role === 'root' || !access.record) {
      await ack(ctx, 'Root alerts are always on.');
      return;
    }
    const kind = ctx.match[1] as keyof BotAdminAlerts;
    const myId = access.record.telegramId;
    const updated = await mutateBotAdmins((current) => {
      const me = current.admins.find((item) => item.telegramId === myId);
      if (!me) return { result: null };
      const nextItem: BotAdminRecord = {
        ...me,
        alerts: { ...me.alerts, [kind]: !me.alerts[kind] },
      };
      return {
        next: { admins: current.admins.map((item) => (item.telegramId === myId ? nextItem : item)) },
        result: nextItem,
      };
    });
    if (!updated) return;
    await ack(ctx, 'Updated');
    const screen = renderMyAlerts({ ...access, record: updated });
    await show(ctx, screen.text, screen.keyboard, 'HTML');
  });

  bot.command('help', async (ctx) => {
    const lang = await userLanguage(ctx);
    await ctx.reply(tr(lang).help, { parse_mode: 'Markdown', ...infoKeyboard(lang, 'command') });
  });

  bot.command('submit', async (ctx) => {
    const lang = await userLanguage(ctx);
    await startWriting(ctx, lang);
  });

  bot.command('name', async (ctx) => {
    const lang = await userLanguage(ctx);
    await ctx.reply(tr(lang).name(anonymousNameFor(ctx.from?.id ?? 0)), { parse_mode: 'Markdown' });
  });

  bot.command('privacy', async (ctx) => {
    const lang = await userLanguage(ctx);
    await ctx.reply(tr(lang).privacy, { parse_mode: 'Markdown', ...infoKeyboard(lang, 'command') });
  });

  bot.command('cancel', async (ctx) => {
    const lang = await userLanguage(ctx);
    const cancellingReply = Boolean(ctx.session.reply);
    const cancellingAdmin = Boolean(ctx.session.addBotAdmin);
    ctx.session.submit = undefined;
    ctx.session.reply = undefined;
    ctx.session.addBotAdmin = undefined;
    if (cancellingAdmin) {
      await ctx.reply(
        'Admin setup cancelled.',
        Markup.inlineKeyboard([[Markup.button.callback('👑 Bot admins', 'admins:list')]]),
      );
    } else if (cancellingReply) {
      await ctx.reply(tr(lang).replyCancelled, Markup.inlineKeyboard([[Markup.button.callback(tr(lang).buttons.menu, 'menu')]]));
    } else {
      await ctx.reply(tr(lang).cancelled, restartKeyboard(lang));
    }
  });

  bot.command('lang_en', async (ctx) => {
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { language: 'en' },
      create: { telegramId: ctx.from?.id ?? 0, language: 'en' },
    });
    await ctx.reply(tr('en').language('en'));
  });

  bot.command('lang_am', async (ctx) => {
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { language: 'am' },
      create: { telegramId: ctx.from?.id ?? 0, language: 'am' },
    });
    await ctx.reply(tr('am').language('am'));
  });

  bot.action('write', async (ctx) => {
    await ack(ctx);
    const lang = await userLanguage(ctx);
    await startWriting(ctx, lang);
  });

  bot.action('menu', async (ctx) => {
    await ack(ctx);
    ctx.session.addBotAdmin = undefined;
    const lang = await userLanguage(ctx);
    const access = await staffAccess(ctx);
    await show(ctx, welcomeText(ctx, lang), await mainMenu(lang, access.isStaff), true);
  });

  bot.action('privacy', async (ctx) => {
    await ack(ctx);
    const lang = await userLanguage(ctx);
    await show(ctx, tr(lang).privacy, infoKeyboard(lang, 'menu'), true);
  });

  bot.action('help', async (ctx) => {
    await ack(ctx);
    const lang = await userLanguage(ctx);
    await show(ctx, tr(lang).help, infoKeyboard(lang, 'menu'), true);
  });

  bot.action('lang', async (ctx) => {
    const lang = (await userLanguage(ctx)) === 'am' ? 'en' : 'am';
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { language: lang },
      create: { telegramId: ctx.from?.id ?? 0, language: lang },
    });
    // Confirm with a toast and redraw the same menu in the new language.
    await ack(ctx, tr(lang).language(lang));
    const access = await staffAccess(ctx);
    await show(ctx, welcomeText(ctx, lang), await mainMenu(lang, access.isStaff), true);
  });

  bot.action(/^admins:test:(\d{1,19})$/, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    const targetId = ctx.match[1]!;
    const target = access.config.admins.find((item) => item.telegramId === targetId);
    if (!target || (access.role !== 'root' && (target.role === 'admin' || isOwnerTelegramId(target.telegramId)))) {
      await ack(ctx, 'Not allowed or not found.', true);
      return;
    }
    const sender = access.role === 'root'
      ? 'Staff Console'
      : ctx.from ? formatDisplayName(ctx.from) : 'Admin';
    try {
      await ctx.telegram.sendMessage(
        target.telegramId,
        `🔔 <b>Test admin alert</b>\n\nHi ${escapeHtml(target.label)}, ${escapeHtml(sender)} verified that your Telegram bot admin alerts are working!`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([[Markup.button.callback('🛡️ Open Staff console', 'admin')]]),
        },
      );
      await ack(ctx, '✅ Test alert delivered to their Telegram!');
    } catch {
      await ack(ctx, '⚠️ Could not deliver — ask them to press Start in this bot first.', true);
    }
  });

  function pendingAlertMarkup(confessionId: string, authorId: string | null, waiting: number, openReports: number) {
    return {
      inline_keyboard: [
        [
          Markup.button.callback('✅ Approve', `mod:pub:${confessionId}`),
          Markup.button.callback('❌ Reject', `mod:rej:${confessionId}`),
        ],
        ...(authorId
          ? [[
              Markup.button.callback('👤 Author’s account', `mod:usr:${authorId}`),
              Markup.button.callback('💬 Their replies', `mod:rep:${authorId}`),
            ]]
          : []),
        [
          Markup.button.callback(`📋 Queue · ${waiting}`, 'mod:q'),
          Markup.button.callback(openReports > 0 ? `🚩 Reports · ${openReports}` : '🚩 Reports', 'mod:rpts'),
        ],
        [
          Markup.button.callback('📊 Overview', 'mod:ov'),
          Markup.button.callback('🗂 History', 'mod:hist'),
        ],
      ],
    };
  }

  function publishedAlertMarkup(confessionId: string, number: number, authorId: string | null, openReports: number) {
    return {
      inline_keyboard: [
        [Markup.button.url(`✅ Approved · #${number} · View`, miniAppPostUrl(number))],
        [Markup.button.callback('🗑 Remove post', `mod:rm:${confessionId}`)],
        ...(authorId
          ? [[
              Markup.button.callback('👤 Author’s account', `mod:usr:${authorId}`),
              Markup.button.callback('💬 Their replies', `mod:rep:${authorId}`),
            ]]
          : []),
        [
          Markup.button.callback(openReports > 0 ? `🚩 Reports · ${openReports}` : '🚩 Reports', 'mod:rpts'),
          Markup.button.callback('📊 Overview', 'mod:ov'),
        ],
      ],
    };
  }

  async function notifyAuthorStandalone(input: {
    telegramId: bigint | null;
    language: string | null;
    action: 'publish' | 'reject' | 'revise';
    number: number | null;
    reason?: string | null;
  }) {
    if (!input.telegramId || input.telegramId <= 0n) return;
    const isAm = input.language === 'am';
    const postTag = input.number ? `#${input.number}` : (isAm ? 'ምስጢርዎ' : 'your confession');
    let text = '';
    if (input.action === 'publish') {
      text = isAm
        ? `✅ <b>ታትሟል</b> — ${postTag} አሁን በDBU Secret ላይ ይታያል።`
        : `✅ <b>Published</b> — ${postTag} is now live on DBU Secret.`;
    } else if (input.action === 'reject') {
      const reasonLine = input.reason ? `\n\n<b>${isAm ? 'ምክንያት' : 'Reason'}:</b> ${escapeHtml(input.reason)}` : '';
      text = isAm
        ? `❌ <b>ውድቅ ተደርጓል</b> — ${postTag} ሊታተም አልቻለም።${reasonLine}`
        : `❌ <b>Not published</b> — ${postTag} was not published.${reasonLine}`;
    } else {
      text = isAm
        ? `✏️ <b>ማስተካከያ ያስፈልጋል</b> — እባክዎ ${postTag}ን አስተካክለው በ /submit እንደገና ይላኩ።`
        : `✏️ <b>Revision requested</b> — Please edit and resubmit using /submit.`;
    }
    const extra = input.action === 'publish' && input.number
      ? { parse_mode: 'HTML' as const, ...Markup.inlineKeyboard([[Markup.button.webApp(isAm ? '👀 በመተግበሪያው ተመልከት' : '👀 View in the app', miniAppPostUrl(input.number))]]) }
      : { parse_mode: 'HTML' as const };
    await bot.telegram.sendMessage(String(input.telegramId), text, extra).catch(() => undefined);
  }

  async function buildQueueScreen(role: ResolvedBotStaffRole = 'root') {
    const items = await prisma.confession.findMany({
      where: { status: { in: ['pending', 'under_review', 'revision_requested'] } },
      orderBy: { createdAt: 'asc' },
      take: 5,
      select: {
        id: true,
        content: true,
        language: true,
        status: true,
        createdAt: true,
        authorId: true,
        author: { select: { telegramId: true } },
        category: { select: { nameEn: true } },
      },
    });
    if (items.length === 0) {
      return {
        text: '✅ <b>Moderation queue is clear!</b>\n\nNo confessions are waiting for review right now.',
        keyboard: Markup.inlineKeyboard([
          [Markup.button.callback('🔄 Refresh', 'mod:q'), Markup.button.callback('✖️ Close', 'mod:close')],
        ]),
      };
    }
    const first = items[0]!;
    const excerpt = escapeHtml(Array.from(first.content.trim()).slice(0, 600).join(''));
    const more = Array.from(first.content.trim()).length > 600 ? '…' : '';
    const hideAuthorButton = role !== 'root' && isOwnerTelegramId(first.author?.telegramId);
    const text = [
      `📋 <b>Review Queue</b> · ${items.length} waiting`,
      `<b>Ref</b> <code>${first.id.slice(0, 6).toUpperCase()}</code> · ${escapeHtml(first.category?.nameEn ?? 'Other')} · ${first.language.toUpperCase()}`,
      '',
      `<blockquote>${excerpt}${more}</blockquote>`,
    ].join('\n');
    const keyboard = Markup.inlineKeyboard([
      [
        Markup.button.callback('✅ Approve', `mod:pub:${first.id}`),
        Markup.button.callback('❌ Reject', `mod:rej:${first.id}`),
      ],
      ...(first.authorId && !hideAuthorButton ? [[Markup.button.callback('👤 Author’s account', `mod:usr:${first.authorId}`)]] : []),
      [
        Markup.button.callback('🔄 Refresh', 'mod:q'),
        Markup.button.callback('✖️ Close', 'mod:close'),
      ],
    ]);
    return { text, keyboard };
  }

  async function buildReportsScreen() {
    const reports = await prisma.report.findMany({
      where: { status: 'open' },
      orderBy: { createdAt: 'asc' },
      take: 5,
      select: {
        id: true,
        reason: true,
        details: true,
        confession: { select: { id: true, confessionNumber: true, content: true } },
      },
    });
    if (reports.length === 0) {
      return {
        text: '✅ <b>No open reports!</b>\n\nAll community reports have been handled.',
        keyboard: Markup.inlineKeyboard([
          [Markup.button.callback('🔄 Refresh', 'mod:rpts'), Markup.button.callback('✖️ Close', 'mod:close')],
        ]),
      };
    }
    const first = reports[0]!;
    const tag = first.confession.confessionNumber ? `#${first.confession.confessionNumber}` : 'Post';
    const excerpt = escapeHtml(Array.from(first.confession.content.trim()).slice(0, 400).join(''));
    const text = [
      `🚩 <b>Open Reports</b> · ${reports.length} open`,
      `<b>Post:</b> ${tag} · <b>Reason:</b> ${escapeHtml(first.reason)}`,
      first.details ? `<b>Details:</b> ${escapeHtml(first.details.slice(0, 200))}` : '',
      '',
      `<blockquote>${excerpt}</blockquote>`,
    ].filter(Boolean).join('\n');
    const keyboard = Markup.inlineKeyboard([
      [
        Markup.button.callback('✅ Dismiss report', `mod:rdis:${first.id}`),
        Markup.button.callback('🗑 Remove post', `mod:rrm:${first.id}`),
      ],
      [
        Markup.button.callback('🔄 Refresh', 'mod:rpts'),
        Markup.button.callback('✖️ Close', 'mod:close'),
      ],
    ]);
    return { text, keyboard };
  }

  async function buildOverviewScreen(role: ResolvedBotStaffRole) {
    const [waiting, published, rejected, openReports, telegramUsers, autoPublish, adminsConfig] = await Promise.all([
      prisma.confession.count({ where: { status: { in: ['pending', 'under_review', 'revision_requested'] } } }),
      prisma.confession.count({ where: { status: 'published' } }),
      prisma.confession.count({ where: { status: 'rejected' } }),
      prisma.report.count({ where: { status: 'open' } }),
      prisma.user.count({ where: { telegramId: { gt: 0n } } }),
      readAutoPublish(),
      readBotAdmins(),
    ]);
    const visibleAdmins = role === 'root'
      ? adminsConfig.admins
      : adminsConfig.admins.filter((a) => !isOwnerTelegramId(a.telegramId));
    const activeAdmins = resolveBotAlertRecipients(
      role === 'root' ? adminTelegramIds() : [],
      { ...adminsConfig, admins: visibleAdmins },
    ).length;
    const canToggleAutoPost = role === 'root' || role === 'admin';
    const text = [
      '📊 <b>DBU Secret · Live Overview</b>',
      '',
      `⏳ <b>Waiting for review:</b> ${waiting}`,
      `✅ <b>Published:</b> ${published}`,
      `❌ <b>Rejected:</b> ${rejected}`,
      `🚩 <b>Open reports:</b> ${openReports}`,
      `👥 <b>Telegram users:</b> ${telegramUsers}`,
      `👑 <b>Active bot admins:</b> ${activeAdmins}`,
      autoPublish ? '⚡ <b>Auto-post:</b> On (live immediately)' : '⏸ <b>Auto-post:</b> Off (requires approval)',
    ].join('\n');
    const keyboard = Markup.inlineKeyboard([
      ...(canToggleAutoPost
        ? [[Markup.button.callback(autoPublish ? '⏸ Turn Auto-post Off' : '⚡ Turn Auto-post On', 'mod:autopost')]]
        : []),
      [
        Markup.button.callback(`📋 Queue · ${waiting}`, 'mod:q'),
        Markup.button.callback(openReports > 0 ? `🚩 Reports · ${openReports}` : '🚩 Reports', 'mod:rpts'),
      ],
      [
        Markup.button.callback('🔄 Refresh', 'mod:ov'),
        Markup.button.callback('✖️ Close', 'mod:close'),
      ],
    ]);
    return { text, keyboard };
  }

  bot.action('mod:noop', async (ctx) => {
    await ack(ctx);
  });

  bot.action('mod:close', async (ctx) => {
    await ack(ctx);
    await ctx.deleteMessage().catch(() => undefined);
  });

  bot.action(/^mod:pub:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const id = ctx.match[1]!;
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        confessionNumber: true,
        content: true,
        authorId: true,
        category: { select: { nameEn: true, nameAm: true } },
        author: { select: { telegramId: true, language: true } },
      },
    });
    if (!confession) {
      await ack(ctx, 'Confession not found.', true);
      return;
    }
    if (confession.status === 'removed') {
      await ack(ctx, 'This confession was already removed.', true);
      return;
    }

    const openReports = await prisma.report.count({ where: { confessionId: id, status: 'open' } }).catch(() => 0);

    const hideAuthorButtons = access.role !== 'root' && isOwnerTelegramId(confession.author?.telegramId);
    const visibleAuthorId = hideAuthorButtons ? null : confession.authorId;

    if (confession.status === 'published' && confession.confessionNumber) {
      await ack(ctx, `Already published as #${confession.confessionNumber}.`);
      await ctx.editMessageReplyMarkup(
        publishedAlertMarkup(id, confession.confessionNumber, visibleAuthorId, openReports),
      ).catch(() => undefined);
      return;
    }

    let assignedNumber = confession.confessionNumber;
    const runPublish = async (tx: {
      $executeRaw?: typeof prisma.$executeRaw;
      confession: Pick<typeof prisma.confession, 'aggregate' | 'update'>;
      auditLog?: Pick<typeof prisma.auditLog, 'create'>;
    }) => {
      const nextNum = assignedNumber ?? (await assignNextConfessionNumber(tx));
      assignedNumber = nextNum;
      await tx.confession.update({
        where: { id },
        data: { status: 'published', confessionNumber: nextNum, rejectionReason: null },
      });
      if (typeof tx.auditLog?.create === 'function') {
        await tx.auditLog.create({
          data: { action: 'publish_confession_from_telegram', entity: 'confession', entityId: id },
        }).catch(() => undefined);
      }
    };

    if (typeof prisma.$transaction === 'function') {
      await prisma.$transaction((tx) => runPublish(tx));
    } else {
      await runPublish(prisma);
    }

    if (!assignedNumber) {
      await ack(ctx, 'Could not assign confession number.', true);
      return;
    }

    if (options.onConfessionDecision) {
      try {
        await options.onConfessionDecision({
          confessionId: id,
          action: 'publish',
          number: assignedNumber,
          content: confession.content,
          categoryEn: confession.category?.nameEn ?? null,
          categoryAm: confession.category?.nameAm ?? null,
          authorTelegramId: confession.author?.telegramId ?? null,
          authorLanguage: confession.author?.language ?? null,
        });
      } catch (error) {
        console.warn(`[bot] Could not deliver publication decision notifications: ${(error as Error).message}`);
      }
    } else {
      await notifyAuthorStandalone({
        telegramId: confession.author?.telegramId ?? null,
        language: confession.author?.language ?? null,
        action: 'publish',
        number: assignedNumber,
      });
      if (confession.author) {
        await notifyPollingSubscribers(token, {
          confessionId: id,
          number: assignedNumber,
          content: confession.content,
          categoryEn: confession.category?.nameEn ?? null,
          categoryAm: confession.category?.nameAm ?? null,
          authorTelegramId: confession.author.telegramId,
        });
      }
    }

    await ack(ctx, `✅ Approved & published as #${assignedNumber}!`);
    await ctx.editMessageReplyMarkup(
      publishedAlertMarkup(id, assignedNumber, visibleAuthorId, openReports),
    ).catch(() => undefined);
  });

  bot.action(/^mod:rej:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const id = ctx.match[1]!;
    await ack(ctx);
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [
        [
          Markup.button.callback('👤 Identifies someone', `mod:rejr:${id}:0`),
          Markup.button.callback('🚫 Harmful / abusive', `mod:rejr:${id}:1`),
        ],
        [
          Markup.button.callback('📢 Spam / ads', `mod:rejr:${id}:2`),
          Markup.button.callback('📌 Off-topic', `mod:rejr:${id}:3`),
        ],
        [
          Markup.button.callback('♻️ Duplicate', `mod:rejr:${id}:4`),
          Markup.button.callback('✏️ Request revision', `mod:rev:${id}`),
        ],
        [Markup.button.callback('◀️ Back', `mod:back:${id}`)],
      ],
    }).catch(() => undefined);
  });

  bot.action(/^mod:rejr:([0-9a-f-]{36}):([0-4])$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const id = ctx.match[1]!;
    const reason = REJECT_REASONS[Number(ctx.match[2])] ?? 'Rule violation';
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        confessionNumber: true,
        content: true,
        category: { select: { nameEn: true, nameAm: true } },
        author: { select: { telegramId: true, language: true } },
      },
    });
    if (!confession) {
      await ack(ctx, 'Confession not found.', true);
      return;
    }
    if (confession.status === 'published' || confession.status === 'removed') {
      await ack(ctx, 'Already handled.', true);
      return;
    }

    await prisma.confession.update({
      where: { id },
      data: { status: 'rejected', rejectionReason: reason },
    });
    if (typeof prisma.auditLog?.create === 'function') {
      await prisma.auditLog.create({
        data: { action: 'reject_confession_from_telegram', entity: 'confession', entityId: id },
      }).catch(() => undefined);
    }

    if (options.onConfessionDecision) {
      try {
        await options.onConfessionDecision({
          confessionId: id,
          action: 'reject',
          number: confession.confessionNumber,
          reason,
          content: confession.content,
          categoryEn: confession.category?.nameEn ?? null,
          categoryAm: confession.category?.nameAm ?? null,
          authorTelegramId: confession.author?.telegramId ?? null,
          authorLanguage: confession.author?.language ?? null,
        });
      } catch {
        // Best-effort notification delivery
      }
    } else {
      await notifyAuthorStandalone({
        telegramId: confession.author?.telegramId ?? null,
        language: confession.author?.language ?? null,
        action: 'reject',
        number: confession.confessionNumber,
        reason,
      });
    }

    await ack(ctx, `❌ Rejected: ${reason}`);
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [
        [Markup.button.callback(`❌ Rejected · ${reason}`, 'mod:noop')],
        [
          Markup.button.callback('✅ Approve instead', `mod:pub:${id}`),
          Markup.button.callback('📋 Queue', 'mod:q'),
        ],
      ],
    }).catch(() => undefined);
  });

  bot.action(/^mod:rev:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const id = ctx.match[1]!;
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        confessionNumber: true,
        content: true,
        category: { select: { nameEn: true, nameAm: true } },
        author: { select: { telegramId: true, language: true } },
      },
    });
    if (!confession || confession.status === 'published' || confession.status === 'removed') {
      await ack(ctx, 'Cannot request revision now.', true);
      return;
    }

    await prisma.confession.update({
      where: { id },
      data: { status: 'revision_requested' },
    });
    if (typeof prisma.auditLog?.create === 'function') {
      await prisma.auditLog.create({
        data: { action: 'request_revision_from_telegram', entity: 'confession', entityId: id },
      }).catch(() => undefined);
    }

    if (options.onConfessionDecision) {
      try {
        await options.onConfessionDecision({
          confessionId: id,
          action: 'revise',
          number: confession.confessionNumber,
          content: confession.content,
          categoryEn: confession.category?.nameEn ?? null,
          categoryAm: confession.category?.nameAm ?? null,
          authorTelegramId: confession.author?.telegramId ?? null,
          authorLanguage: confession.author?.language ?? null,
        });
      } catch {
        // Best-effort notification delivery
      }
    } else {
      await notifyAuthorStandalone({
        telegramId: confession.author?.telegramId ?? null,
        language: confession.author?.language ?? null,
        action: 'revise',
        number: confession.confessionNumber,
      });
    }

    await ack(ctx, '✏️ Revision requested');
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [
        [Markup.button.callback('✏️ Revision requested', 'mod:noop')],
        [Markup.button.callback('✅ Approve', `mod:pub:${id}`), Markup.button.callback('📋 Queue', 'mod:q')],
      ],
    }).catch(() => undefined);
  });

  bot.action(/^mod:back:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const id = ctx.match[1]!;
    await ack(ctx);
    const [confession, waiting, openReports] = await Promise.all([
      prisma.confession.findUnique({
        where: { id },
        select: { status: true, confessionNumber: true, authorId: true, author: { select: { telegramId: true } } },
      }),
      prisma.confession.count({ where: { status: { in: ['pending', 'under_review', 'revision_requested'] } } }),
      prisma.report.count({ where: { status: 'open' } }),
    ]);
    if (!confession) return;
    const visibleAuthorId = access.role !== 'root' && isOwnerTelegramId(confession.author?.telegramId)
      ? null
      : confession.authorId;
    if (confession.status === 'published' && confession.confessionNumber) {
      await ctx.editMessageReplyMarkup(
        publishedAlertMarkup(id, confession.confessionNumber, visibleAuthorId, openReports),
      ).catch(() => undefined);
      return;
    }
    await ctx.editMessageReplyMarkup(
      pendingAlertMarkup(id, visibleAuthorId, waiting, openReports),
    ).catch(() => undefined);
  });

  bot.action(/^mod:rm:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const id = ctx.match[1]!;
    await prisma.confession.update({ where: { id }, data: { status: 'removed' } });
    await prisma.report.updateMany({
      where: { confessionId: id, status: { in: ['open', 'reviewing'] } },
      data: { status: 'resolved', resolvedAt: new Date() },
    }).catch(() => undefined);
    if (typeof prisma.auditLog?.create === 'function') {
      await prisma.auditLog.create({
        data: { action: 'remove_confession_from_telegram', entity: 'confession', entityId: id },
      }).catch(() => undefined);
    }
    await ack(ctx, '🗑 Post removed');
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [[Markup.button.callback('🗑 Removed', 'mod:noop'), Markup.button.callback('📋 Queue', 'mod:q')]],
    }).catch(() => undefined);
  });

  bot.action(/^mod:usr:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    if (access.role !== 'root' && access.role !== 'admin') {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    const userId = ctx.match[1]!;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        alias: true,
        telegramId: true,
        telegramUsername: true,
        telegramFirstName: true,
        telegramLastName: true,
        language: true,
        isBanned: true,
        createdAt: true,
        _count: { select: { confessions: true, comments: true } },
      },
    });
    if (!user || (isOwnerTelegramId(user.telegramId) && access.role !== 'root')) {
      await ack(ctx, 'Account details unavailable.', true);
      return;
    }
    await ack(ctx);
    const name = [user.telegramFirstName, user.telegramLastName].filter(Boolean).join(' ') || 'Unknown';
    const tg = user.telegramId > 0n;
    const text = [
      '👤 <b>Author Account</b>',
      '',
      `<b>Public alias:</b> ${escapeHtml(user.alias ?? 'Not set')}`,
      tg ? `<b>Telegram:</b> ${escapeHtml(name)}${user.telegramUsername ? ` (@${escapeHtml(user.telegramUsername)})` : ''}` : '<b>Kind:</b> Web visitor',
      tg ? `<b>Telegram ID:</b> <code>${String(user.telegramId)}</code>` : '',
      `<b>Status:</b> ${user.isBanned ? '⛔ Banned' : '🟢 Active'} · <b>Language:</b> ${user.language.toUpperCase()}`,
      `<b>Activity:</b> ${user._count.confessions} confessions · ${user._count.comments} replies`,
    ].filter(Boolean).join('\n');
    await ctx.reply(text, {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([
        [
          Markup.button.callback(user.isBanned ? '✅ Unban user' : '🚫 Ban user', `mod:ban:${user.id}`),
          Markup.button.callback('💬 Their replies', `mod:rep:${user.id}`),
        ],
        [Markup.button.callback('✖️ Close', 'mod:close')],
      ]),
    });
  });

  bot.action(/^mod:ban:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    const userId = ctx.match[1]!;
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, telegramId: true, isBanned: true } });
    if (!user || isOwnerTelegramId(user.telegramId)) {
      await ack(ctx, user ? 'Protected account.' : 'User not found.', true);
      return;
    }
    const nextBanned = !user.isBanned;
    await prisma.user.update({ where: { id: userId }, data: { isBanned: nextBanned } });
    if (typeof prisma.auditLog?.create === 'function') {
      await prisma.auditLog.create({
        data: { action: nextBanned ? 'ban_user' : 'unban_user', entity: 'user', entityId: userId },
      }).catch(() => undefined);
    }
    await ack(ctx, nextBanned ? '🚫 User banned' : '✅ User unbanned');
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [
        [
          Markup.button.callback(nextBanned ? '✅ Unban user' : '🚫 Ban user', `mod:ban:${user.id}`),
          Markup.button.callback('💬 Their replies', `mod:rep:${user.id}`),
        ],
        [Markup.button.callback('✖️ Close', 'mod:close')],
      ],
    }).catch(() => undefined);
  });

  bot.action(/^mod:rep:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const userId = ctx.match[1]!;
    if (access.role !== 'root') {
      const targetUser = await prisma.user.findUnique({ where: { id: userId }, select: { telegramId: true } }).catch(() => null);
      if (targetUser && isOwnerTelegramId(targetUser.telegramId)) {
        await ack(ctx);
        await ctx.reply(
          '💬 <b>No visible replies from this user.</b>',
          { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('✖️ Close', 'mod:close')]]) },
        );
        return;
      }
    }
    const comments = await prisma.comment.findMany({
      where: { authorId: userId, status: 'published' },
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: {
        id: true,
        content: true,
        confession: { select: { confessionNumber: true } },
      },
    });
    await ack(ctx);
    if (comments.length === 0) {
      await ctx.reply(
        '💬 <b>No visible replies from this user.</b>',
        { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('✖️ Close', 'mod:close')]]) },
      );
      return;
    }
    const lines = ['💬 <b>Recent Replies by Author</b>', ''];
    const rows: ReturnType<typeof Markup.button.callback>[][] = [];
    for (const [idx, c] of comments.entries()) {
      const postTag = c.confession.confessionNumber ? `#${c.confession.confessionNumber}` : 'Post';
      const previewText = escapeHtml(Array.from(c.content.trim()).slice(0, 110).join(''));
      lines.push(`${idx + 1}. <b>${postTag}</b>: ${previewText}`);
      rows.push([Markup.button.callback(`🗑 Remove reply #${idx + 1}`, `mod:crm:${c.id}`)]);
    }
    rows.push([Markup.button.callback('✖️ Close', 'mod:close')]);
    await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
  });

  bot.action(/^mod:crm:([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const commentId = ctx.match[1]!;
    await prisma.comment.update({ where: { id: commentId }, data: { status: 'removed' } });
    if (typeof prisma.auditLog?.create === 'function') {
      await prisma.auditLog.create({
        data: { action: 'remove_comment_from_telegram', entity: 'comment', entityId: commentId },
      }).catch(() => undefined);
    }
    await ack(ctx, '🗑 Reply removed');
  });

  bot.action('mod:q', async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || !access.role) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    await ack(ctx);
    const screen = await buildQueueScreen(access.role);
    await ctx.reply(screen.text, { parse_mode: 'HTML', ...screen.keyboard });
  });

  bot.action('mod:rpts', async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    await ack(ctx);
    const screen = await buildReportsScreen();
    await ctx.reply(screen.text, { parse_mode: 'HTML', ...screen.keyboard });
  });

  bot.action(/^mod:(rdis|rrm):([0-9a-f-]{36})$/i, async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const action = ctx.match[1]!;
    const reportId = ctx.match[2]!;
    const report = await prisma.report.findUnique({ where: { id: reportId }, select: { id: true, confessionId: true } });
    if (!report) {
      await ack(ctx, 'Report not found.', true);
      return;
    }
    if (action === 'rrm') {
      await prisma.confession.update({ where: { id: report.confessionId }, data: { status: 'removed' } });
      await prisma.report.updateMany({
        where: { confessionId: report.confessionId, status: { in: ['open', 'reviewing'] } },
        data: { status: 'resolved', resolvedAt: new Date() },
      });
      await ack(ctx, '🗑 Post removed & report resolved');
    } else {
      await prisma.report.update({ where: { id: reportId }, data: { status: 'dismissed', resolvedAt: new Date() } });
      await ack(ctx, '✅ Report dismissed');
    }
    const screen = await buildReportsScreen();
    await show(ctx, screen.text, screen.keyboard, 'HTML');
  });

  bot.action('mod:ov', async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || !access.role) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    await ack(ctx);
    const screen = await buildOverviewScreen(access.role);
    await ctx.reply(screen.text, { parse_mode: 'HTML', ...screen.keyboard });
  });

  bot.action('mod:autopost', async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff || (access.role !== 'root' && access.role !== 'admin')) {
      await ack(ctx, 'Admins only.', true);
      return;
    }
    const nextValue = !(await readAutoPublish());
    await prisma.$executeRaw`
      INSERT INTO bot_menu_settings (id, config, updated_at)
      VALUES ('publishing', ${JSON.stringify({ autoPublish: nextValue })}::jsonb, NOW())
      ON CONFLICT (id) DO UPDATE
      SET config = EXCLUDED.config, updated_at = NOW()
    `;
    await ack(ctx, nextValue ? '⚡ Auto-post turned On' : '⏸ Auto-post turned Off');
    const screen = await buildOverviewScreen(access.role);
    await show(ctx, screen.text, screen.keyboard, 'HTML');
  });

  bot.action('mod:hist', async (ctx) => {
    const access = await staffAccess(ctx);
    if (!access.isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    await ack(ctx);
    const items = await prisma.confession.findMany({
      where: { status: { in: ['published', 'rejected', 'removed'] } },
      orderBy: { updatedAt: 'desc' },
      take: 8,
      select: { id: true, confessionNumber: true, status: true, content: true },
    });
    if (items.length === 0) {
      await ctx.reply(
        '🗂 <b>No moderation history yet.</b>',
        { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('✖️ Close', 'mod:close')]]) },
      );
      return;
    }
    const lines = ['🗂 <b>Recent Decisions</b>', ''];
    for (const item of items) {
      const icon = item.status === 'published' ? '✅' : item.status === 'rejected' ? '❌' : '🗑';
      const tag = item.confessionNumber ? `#${item.confessionNumber}` : item.id.slice(0, 6).toUpperCase();
      const excerpt = escapeHtml(Array.from(item.content.trim()).slice(0, 70).join(''));
      lines.push(`${icon} <b>${tag}</b> · ${excerpt}`);
    }
    await ctx.reply(lines.join('\n'), {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([[Markup.button.callback('✖️ Close', 'mod:close')]]),
    });
  });

  bot.action(/^cat:(.+)$/, async (ctx) => {
    const slug = ctx.match[1] ?? 'skip';
    const state = ctx.session.submit;
    const lang = state?.language ?? await userLanguage(ctx);
    await ack(ctx);

    const content = repliedDraft(ctx) ?? state?.content;
    if (!content || content.length < MIN_LEN) {
      await show(ctx, tr(lang).sessionExpired, restartKeyboard(lang));
      return;
    }

    const category = slug === 'skip'
      ? null
      : await prisma.category.findUnique({ where: { slug } });
    if (slug !== 'skip' && !category) {
      await show(ctx, tr(lang).sessionExpired, restartKeyboard(lang));
      return;
    }

    ctx.session.submit = {
      content,
      language: lang,
      categorySlug: category?.slug ?? 'skip',
    };
    const contentChars = Array.from(content);
    const preview = contentChars.slice(0, 2500).join('');
    const wasShortened = contentChars.length > 2500;
    const categoryText = category
      ? categoryLabel(category, lang)
      : `🗂️ ${lang === 'am' ? 'ሌላ' : 'Other'}`;
    const copy = tr(lang);
    const reviewMessage = [
      copy.reviewPrompt,
      '',
      `${copy.reviewCategory}: ${categoryText}`,
      '',
      preview,
      ...(wasShortened ? ['', copy.shortenedPreview] : []),
    ].join('\n');
    // The picker becomes the review, so old category buttons can't be tapped again.
    await show(ctx, reviewMessage, reviewKeyboard(lang, category?.slug ?? 'skip', await readAutoPublish()));
  });

  bot.action(/^reply:(.+)$/, async (ctx) => {
    const confessionId = ctx.match[1];
    const confession = await prisma.confession.findUnique({
      where: { id: confessionId },
      select: { id: true, status: true, confessionNumber: true },
    });
    const lang = await userLanguage(ctx);
    if (!confession || confession.status !== 'published') {
      await ack(ctx, tr(lang).replyUnavailable, true);
      return;
    }

    ctx.session.submit = undefined;
    ctx.session.reply = {
      confessionId: confession.id,
      language: lang,
    };
    await ack(ctx);
    await ctx.reply(
      tr(lang).replyPrompt(confessionTag(confession.confessionNumber, lang)),
      Markup.forceReply().placeholder(tr(lang).placeholders.comment),
    );
  });

  // "💬 Reply" under a "New reply to your comment" message answers that comment, in its thread.
  // Telegram allows 64 bytes of button data, so the button carries only the comment's id.
  bot.action(/^rc:([0-9a-f-]{36})$/i, async (ctx) => {
    const commentId = ctx.match[1]!;
    const lang = await userLanguage(ctx);
    const target = await prisma.comment.findFirst({
      where: { id: commentId, ...VISIBLE_COMMENT, confession: { status: 'published' } },
      select: { id: true, confessionId: true, confession: { select: { confessionNumber: true } } },
    });
    if (!target) {
      await ack(ctx, tr(lang).replyUnavailable, true);
      return;
    }

    ctx.session.submit = undefined;
    ctx.session.reply = { confessionId: target.confessionId, language: lang, replyToId: target.id };
    await ack(ctx);
    await ctx.reply(
      tr(lang).replyToCommentPrompt(confessionTag(target.confession.confessionNumber, lang)),
      Markup.forceReply().placeholder(tr(lang).placeholders.comment),
    );
  });

  bot.action(/^cmrm:([0-9a-f-]{36})$/i, async (ctx) => {
    if (!(await staffAccess(ctx)).isStaff) {
      await ack(ctx, 'Staff only.', true);
      return;
    }
    const commentId = ctx.match[1]!;
    let outcome: 'removed' | 'already_removed' | 'not_found';
    if (options.onRemoveCommentMedia) {
      outcome = await options.onRemoveCommentMedia(commentId, ctx.from?.id ?? 0);
    } else {
      const existing = await prisma.comment.findUnique({ where: { id: commentId }, select: { id: true, status: true } });
      if (!existing) outcome = 'not_found';
      else if (existing.status === 'removed') outcome = 'already_removed';
      else {
        await prisma.comment.update({ where: { id: commentId }, data: { status: 'removed' } });
        outcome = 'removed';
      }
    }
    if (outcome === 'not_found') {
      await ack(ctx, 'Comment not found.', true);
      return;
    }
    await ack(ctx, outcome === 'already_removed' ? 'Already removed.' : 'Removed.');
    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [[Markup.button.callback('🗑 Removed', 'cmrm:done')]] });
    } catch {
      /* ignore if message can no longer be edited */
    }
  });

  bot.action('cmrm:done', async (ctx) => {
    await ack(ctx, 'Already removed.');
  });

  bot.action(/^confession:confirm(?::(.+))?$/, async (ctx) => {
    const key = callbackMessageKey(ctx);
    // A double tap delivers two callbacks, possibly to two servers; only the first may create a confession.
    // The claim is shared through storage and kept once the confession exists, so a late tap can't resend it.
    if (key) {
      if (submitting.has(key)) {
        await ack(ctx, tr(ctx.session.submit?.language ?? await userLanguage(ctx)).toasts.sending);
        return;
      }
      if (!(await storage.claim(`confirm:${key}`, SUBMITTED_LOCK_MS))) {
        await ack(ctx, tr(ctx.session.submit?.language ?? await userLanguage(ctx)).toasts.alreadySent);
        return;
      }
      submitting.add(key);
    }
    let sent = false;
    try {
      sent = await submitDraft(ctx, ctx.match[1]);
    } finally {
      if (key) {
        submitting.delete(key);
        // Nothing was created (expired draft, or an error): let the next tap try again.
        if (!sent) {
          await storage.release(`confirm:${key}`).catch((error) => {
            console.warn(`[bot] Could not release a Submit tap: ${(error as Error).message}`);
          });
        }
      }
    }
  });

  bot.action('confession:category', async (ctx) => {
    const state = ctx.session.submit;
    const lang = state?.language ?? await userLanguage(ctx);
    await ack(ctx);
    const content = repliedDraft(ctx) ?? state?.content;
    if (!content || content.length < MIN_LEN) {
      await show(ctx, tr(lang).sessionExpired, restartKeyboard(lang));
      return;
    }
    await show(ctx, tr(lang).categoryPrompt, await categoriesKeyboard(lang));
  });

  bot.action('confession:edit', async (ctx) => {
    const lang = ctx.session.submit?.language ?? await userLanguage(ctx);
    await ack(ctx);
    await show(ctx, tr(lang).editing, Markup.inlineKeyboard([]));
    await startWriting(ctx, lang);
  });

  bot.action('confession:cancel', async (ctx) => {
    const lang = ctx.session.submit?.language ?? await userLanguage(ctx);
    await ack(ctx);
    ctx.session.submit = undefined;
    await show(ctx, tr(lang).cancelled, restartKeyboard(lang));
  });

  bot.on('text', async (ctx) => {
    if (ctx.session.addBotAdmin?.step === 'await_target') {
      await handleAdminCandidate(ctx, ctx.message.text);
      return;
    }
    const lang = await userLanguage(ctx);
    const replyState = ctx.session.reply;
    if (replyState) {
      const content = ctx.message.text.trim();
      if (!content) {
        await ctx.reply(
          tr(replyState.language).replyEmpty,
          Markup.forceReply().placeholder(tr(replyState.language).placeholders.comment),
        );
        return;
      }
      // Too long: the reply stays open, so a shorter version can be sent straight away.
      if (content.length > COMMENT_MAX_LENGTH) {
        await ctx.reply(
          tr(replyState.language).replyTooLong(COMMENT_MAX_LENGTH.toLocaleString('en-US')),
          Markup.forceReply().placeholder(tr(replyState.language).placeholders.comment),
        );
        return;
      }

      const confession = await prisma.confession.findUnique({
        where: { id: replyState.confessionId },
        select: {
          id: true,
          status: true,
          confessionNumber: true,
          author: { select: { id: true, telegramId: true, language: true } },
        },
      });
      if (!confession || confession.status !== 'published') {
        ctx.session.reply = undefined;
        await ctx.reply(tr(replyState.language).replyUnavailable);
        return;
      }

      const user = await prisma.user.upsert({
        where: { telegramId: ctx.from?.id ?? 0 },
        update: {},
        create: { telegramId: ctx.from?.id ?? 0, language: replyState.language },
        select: { id: true, isBanned: true },
      });
      if (user.isBanned) {
        ctx.session.reply = undefined;
        await ctx.reply(tr(replyState.language).replyNotAllowed);
        return;
      }
      // The same hidden flood guard as the app: at most 15 comments a minute, counted across the app and the bot.
      const recent = await prisma.comment.count({
        where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - COMMENT_FLOOD_LIMIT.windowMs) } },
      });
      if (recent >= COMMENT_FLOOD_LIMIT.count) {
        await ctx.reply(
          tr(replyState.language).replyTooFast,
          Markup.forceReply().placeholder(tr(replyState.language).placeholders.comment),
        );
        return;
      }

      // A reply answers a comment that is still visible, and joins its thread (threads stay one level deep).
      let parentId: string | null = null;
      let replyToId: string | null = null;
      if (replyState.replyToId) {
        const target = await prisma.comment.findFirst({
          where: { id: replyState.replyToId, confessionId: confession.id, ...VISIBLE_COMMENT },
          select: { id: true, parentId: true },
        });
        if (!target) {
          ctx.session.reply = undefined;
          await ctx.reply(tr(replyState.language).replyUnavailable);
          return;
        }
        parentId = target.parentId ?? target.id;
        replyToId = target.id;
      }
      // The confessor's comments on their own confession show as "Author", never with their username.
      const asConfessor = confession.author?.id === user.id;

      const comment = await prisma.comment.create({
        data: { confessionId: confession.id, authorId: user.id, content, parentId, replyToId, asConfessor },
        select: { id: true },
      });
      ctx.session.reply = undefined;
      if (options.onCommentPosted) {
        try {
          await options.onCommentPosted(comment.id);
        } catch (error) {
          console.warn(`[bot] Could not hand a comment to the comment notices: ${(error as Error).message}`);
        }
      }
      const tag = confessionTag(confession.confessionNumber, replyState.language);
      await ctx.reply(
        replyToId ? tr(replyState.language).replyToCommentPosted(tag) : tr(replyState.language).replyPosted(tag),
        Markup.inlineKeyboard([[
          Markup.button.webApp(
            tr(replyState.language).buttons.viewInApp,
            replyToId
              ? miniAppCommentUrl(confession.confessionNumber, comment.id)
              : miniAppPostUrl(confession.confessionNumber),
          ),
        ]]),
      );

      if (
        !options.onCommentPosted
        && !replyToId
        && confession.author
        && confession.author.id !== user.id
        && confession.author.telegramId > 0n
      ) {
        const ownerLang = confession.author.language === 'am' ? 'am' : 'en';
        const quotedComment = escapeHtml(commentPreview(content));
        const notice = tr(ownerLang).commentNotice(
          confessionTag(confession.confessionNumber, ownerLang),
          quotedComment,
        );
        try {
          await bot.telegram.sendMessage(String(confession.author.telegramId), notice, {
            parse_mode: 'HTML',
            ...commentNoticeKeyboard(ownerLang, confession),
          });
        } catch (error) {
          console.warn(`[bot] Could not notify confession author about a comment: ${(error as Error).message}`);
        }
      }
      return;
    }

    const state = ctx.session.submit;
    const replyTo = 'reply_to_message' in ctx.message ? (ctx.message.reply_to_message as { from?: { is_bot?: boolean } } | undefined) : undefined;
    const isReplyToBot = Boolean(replyTo?.from?.is_bot);
    if (!state && !isReplyToBot) {
      await ctx.reply(tr(lang).help, { parse_mode: 'Markdown', ...infoKeyboard(lang, 'command') });
      return;
    }

    const text = ctx.message.text.trim();
    const activeLang = state?.language ?? lang;
    if (text.length < MIN_LEN) {
      await ctx.reply(tr(activeLang).tooShort, Markup.forceReply().placeholder(tr(activeLang).placeholders.confession));
      return;
    }

    ctx.session.submit = {
      ...state,
      content: text,
      language: activeLang,
    };
    await ctx.reply(tr(activeLang).categoryPrompt, {
      reply_parameters: { message_id: ctx.message.message_id },
      ...(await categoriesKeyboard(activeLang)),
    });
  });

  bot.on('message', async (ctx) => {
    if (ctx.session.addBotAdmin?.step === 'await_target') {
      await handleAdminCandidate(ctx);
    }
  });

  return bot;
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const botToken = process.env.TELEGRAM_BOT_TOKEN;

if (botToken && !process.env.VERCEL && isDirectRun) {
  void (async () => {
    try {
      await prisma.$connect();
    } catch (error) {
      console.error(`[bot] Database connection failed; bot not started: ${(error as Error).message}`);
      process.exitCode = 1;
      return;
    }

    console.log('[bot] Database connected');
    const bot = createBot(botToken, {
      onConfessionPublished: (confession) => {
        void notifyPollingSubscribers(botToken, confession);
      },
    });
    if (process.env.BOT_MODE !== 'webhook') {
      // Polling would delete the webhook and quietly move the live bot onto this computer.
      const webhook = await bot.telegram.getWebhookInfo().catch(() => null);
      if (webhook?.url) {
        console.log(`[bot] Telegram sends this bot's messages to ${webhook.url}, so the bot is already running there.`);
        console.log('[bot] This copy will not start. To run the bot here instead, delete the webhook first, then restart this.');
        await prisma.$disconnect();
        return;
      }
    }
    void syncBotMenu(bot.telegram);
    if (process.env.BOT_MODE === 'webhook' && process.env.WEBHOOK_URL) {
      bot.telegram.setWebhook(`${process.env.WEBHOOK_URL}/webhook`).then(() => {
        console.log('webhook set');
      }).catch((error) => {
        console.error(`[bot] Could not configure webhook: ${(error as Error).message}`);
        process.exitCode = 1;
      });
    } else {
      // Telegraf 4.16's launch() settles only when polling stops; this callback runs once it starts.
      bot.launch(() => console.log('bot polling started')).catch((error) => {
        // Usually a 409: another copy of the bot, or a webhook, took over. Say so instead of crashing.
        console.error(`[bot] Polling stopped: ${(error as Error).message}`);
        process.exitCode = 1;
      });
    }
    process.once('SIGINT', () => bot.stop('SIGINT'));
    process.once('SIGTERM', () => bot.stop('SIGTERM'));
  })();
} else if (!process.env.VERCEL && isDirectRun) {
  console.warn('TELEGRAM_BOT_TOKEN not set; bot not started.');
}
