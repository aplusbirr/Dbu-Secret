import { Telegraf, Markup, session, Context } from 'telegraf';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPendingConfession, createPublishedConfession, prisma, readAutoPublish } from '@dbu/database';
import {
  DEFAULT_BOT_MENU_CONFIG,
  anonymousNameFor,
  validateBotMenuConfig,
  type BotMenuButton,
  type BotMenuButtonId,
} from '@dbu/shared';
import { COMMENT_FLOOD_LIMIT, COMMENT_MAX_LENGTH } from '@dbu/types';
import { memoryStorage, type BotStorage } from './storage.js';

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

interface SessionData {
  submit?: SubmitState;
  reply?: ReplyState;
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
      `/notifications — turn new-confession messages on or off`,
      `/privacy — read our privacy guidance`,
      `/cancel — cancel the current submission or reply`,
      // Escaped: in Telegram Markdown a bare "_" pair turns "en · /lang" into italics.
      `/lang\\_en · /lang\\_am — change language`,
    ].join('\n'),
    language: (l: Lang) => (l === 'am' ? `ቋንቋው ወደ አማርኛ ተቀይሯል።` : `Language changed to English.`),
    notifications: (on: boolean) => [
      `*Bot notifications*`,
      ``,
      `About your own confessions — always on:`,
      `· the bot confirms publication in this chat`,
      `· when someone comments on it`,
      ``,
      on ? `New confessions — 🔔 *On*` : `New confessions — 🔕 *Off*`,
      on
        ? `You get a message each time a confession is published.`
        : `You won’t get a message when a confession is published.`,
    ].join('\n'),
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
      alertsOff: '🔕 Turn off new confessions',
      alertsOn: '🔔 Turn on new confessions',
    },
    placeholders: {
      confession: 'Type your confession…',
      comment: 'Write your comment…',
    },
    toasts: {
      sending: '⏳ Sending…',
      alreadySent: '✅ Already sent',
      alertsOff: '🔕 New-confession messages turned off',
      alertsOn: '🔔 New-confession messages turned on',
    },
    commands: [
      { command: 'start', description: 'Welcome and main menu' },
      { command: 'submit', description: 'Write a confession' },
      { command: 'privacy', description: 'How your anonymity is protected' },
      { command: 'notifications', description: 'Turn new-confession messages on or off' },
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
      `/notifications — የአዲስ ምስጢር ማሳወቂያዎችን አብራ ወይም አጥፋ`,
      `/privacy — የግላዊነት መመሪያን አንብብ`,
      `/cancel — ማቅረቢያን ወይም ምላሽን ሰርዝ`,
      `/lang\\_en · /lang\\_am — ቋንቋ ቀይር`,
    ].join('\n'),
    language: (l: Lang) => (l === 'am' ? `ቋንቋው ወደ አማርኛ ተቀይሯል።` : `Language changed to English.`),
    notifications: (on: boolean) => [
      `*የቦት ማሳወቂያዎች*`,
      ``,
      `ስለራስዎ ምስጢሮች — ሁልጊዜ ይደርስዎታል፦`,
      `· ታትሞ በዚህ ውይይት ይረጋገጥልዎታል`,
      `· በምስጢርዎ ላይ አስተያየት ሲጻፍ`,
      ``,
      on ? `አዲስ ምስጢሮች — 🔔 *በርቷል*` : `አዲስ ምስጢሮች — 🔕 *ጠፍቷል*`,
      on
        ? `አዲስ ምስጢር በታተመ ቁጥር መልእክት ይደርስዎታል።`
        : `አዲስ ምስጢር ሲታተም መልእክት አይደርስዎትም።`,
    ].join('\n'),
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
      alertsOff: '🔕 የአዲስ ምስጢር ማሳወቂያ አጥፋ',
      alertsOn: '🔔 የአዲስ ምስጢር ማሳወቂያ አብራ',
    },
    placeholders: {
      confession: 'ምስጢርዎን ይጻፉ…',
      comment: 'አስተያየትዎን ይጻፉ…',
    },
    toasts: {
      sending: '⏳ በመላክ ላይ…',
      alreadySent: '✅ አስቀድሞ ተልኳል',
      alertsOff: '🔕 የአዲስ ምስጢር ማሳወቂያዎች ጠፍተዋል',
      alertsOn: '🔔 የአዲስ ምስጢር ማሳወቂያዎች በርተዋል',
    },
    commands: [
      { command: 'start', description: 'መግቢያና ዋና ምናሌ' },
      { command: 'submit', description: 'ምስጢር ጻፍ' },
      { command: 'privacy', description: 'ስም-አልባነትዎ እንዴት እንደሚጠበቅ' },
      { command: 'notifications', description: 'የአዲስ ምስጢር ማሳወቂያዎችን አብራ ወይም አጥፋ' },
      { command: 'name', description: 'በይፋ የሚታይ ስምዎ' },
      { command: 'cancel', description: 'የጀመሩትን ሂደት ሰርዝ' },
      { command: 'help', description: 'ሁሉም ትዕዛዞች' },
    ],
  };
  return lang === 'am' ? am : en;
}

function miniAppUrl(): string {
  return process.env.MINIAPP_URL?.trim() || DEFAULT_MINIAPP_URL;
}

/** Telegram IDs that get staff alerts and the staff console in the bot. */
function adminTelegramIds(): string[] {
  return (process.env.ADMIN_TELEGRAM_IDS ?? process.env.VITE_ADMIN_IDS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => /^\d+$/.test(value));
}

function isStaff(ctx: Context): boolean {
  return ctx.from !== undefined && adminTelegramIds().includes(String(ctx.from.id));
}

function adminConsoleUrl(params: Record<string, string> = {}): string {
  const url = new URL(process.env.ADMIN_URL?.trim() || 'https://dbu-secret-bot.vercel.app/admin');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

/** Every console section as a button, with the live counts that need attention. */
async function staffConsole(openedFromMenu: boolean) {
  const [waiting, openReports, autoPublish] = await Promise.all([
    prisma.confession.count({ where: { status: { in: ['pending', 'under_review', 'revision_requested'] } } }),
    prisma.report.count({ where: { status: 'open' } }),
    readAutoPublish(),
  ]);
  const open = (label: string, section: string) => Markup.button.url(label, adminConsoleUrl({ section }));
  const text = [
    '🛡️ *DBU Secret · Staff console*',
    '',
    `⏳ *${waiting}* waiting for review`,
    `🚩 *${openReports}* open ${openReports === 1 ? 'report' : 'reports'}`,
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

/** Under the notifications screen: the new-confession switch, then the menu and the main action. */
function alertsKeyboard(lang: Lang, on: boolean) {
  const b = tr(lang).buttons;
  return Markup.inlineKeyboard([
    [on ? Markup.button.callback(b.alertsOff, 'alerts:off:screen') : Markup.button.callback(b.alertsOn, 'alerts:on:screen')],
    [Markup.button.callback(b.menu, 'menu'), Markup.button.callback(b.write, 'write')],
  ]);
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
  if (number) return `#${String(number).padStart(4, '0')}`;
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
async function show(ctx: Ctx, text: string, keyboard: InlineMarkup, markdown = false): Promise<void> {
  const extra = { ...(markdown ? { parse_mode: 'Markdown' as const } : {}), ...keyboard };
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
}

export type PublishedBotConfession = {
  confessionId: string;
  number: number;
  content: string;
  categoryEn: string | null;
  categoryAm: string | null;
  authorTelegramId: bigint;
};

export async function notifyPollingSubscribers(
  token: string,
  confession: PublishedBotConfession,
): Promise<void> {
  try {
    const users = await prisma.user.findMany({
      where: { telegramId: { gt: 0n }, notifyNewConfessions: true },
      select: { telegramId: true, language: true },
    });
    const audience = users.filter((user) => user.telegramId !== confession.authorTelegramId);
    if (audience.length === 0) return;

    const postUrl = new URL(process.env.MINIAPP_URL?.trim() || DEFAULT_MINIAPP_URL);
    postUrl.searchParams.set('post', String(confession.number));
    const number = `#${String(confession.number).padStart(4, '0')}`;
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

  /** The student's language, and whether they get a message for each new confession (yes unless they turned it off). */
  async function userAlerts(ctx: Ctx): Promise<{ lang: Lang; on: boolean }> {
    const existing = await prisma.user.findUnique({ where: { telegramId: ctx.from?.id ?? 0 } });
    return { lang: existing?.language === 'am' ? 'am' : 'en', on: existing?.notifyNewConfessions !== false };
  }

  /** Saves the new-confession setting. Returns the student's language, for the answer. */
  async function setAlerts(ctx: Ctx, on: boolean): Promise<Lang> {
    const lang = await userLanguage(ctx);
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { notifyNewConfessions: on },
      create: { telegramId: ctx.from?.id ?? 0, language: lang, notifyNewConfessions: on },
    });
    return lang;
  }

  function welcomeText(ctx: Ctx, lang: Lang): string {
    return tr(lang).welcome(anonymousNameFor(ctx.from?.id ?? 0));
  }

  async function showWelcome(ctx: Ctx, lang: Lang) {
    await ctx.reply(welcomeText(ctx, lang), { parse_mode: 'Markdown', ...await mainMenu(lang, isStaff(ctx)) });
  }

  async function startWriting(ctx: Ctx, lang: Lang) {
    ctx.session.reply = undefined;
    ctx.session.submit = { language: lang };
    await ctx.reply(tr(lang).submitPrompt, Markup.forceReply().placeholder(tr(lang).placeholders.confession));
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
    await showWelcome(ctx, lang);
  });

  bot.command('menu', async (ctx) => {
    const lang = await userLanguage(ctx);
    await showWelcome(ctx, lang);
  });

  bot.command('admin', async (ctx) => {
    if (!isStaff(ctx)) {
      // Not staff: answer as for any other unknown command.
      const lang = await userLanguage(ctx);
      await ctx.reply(tr(lang).help, { parse_mode: 'Markdown', ...infoKeyboard(lang, 'command') });
      return;
    }
    const staff = await staffConsole(false);
    await ctx.reply(staff.text, { parse_mode: 'Markdown', ...staff.keyboard });
  });

  bot.action('admin', async (ctx) => {
    await ack(ctx);
    if (!isStaff(ctx)) return;
    const staff = await staffConsole(true);
    await show(ctx, staff.text, staff.keyboard, true);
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

  bot.command('notifications', async (ctx) => {
    const { lang, on } = await userAlerts(ctx);
    await ctx.reply(tr(lang).notifications(on), { parse_mode: 'Markdown', ...alertsKeyboard(lang, on) });
  });

  bot.command('cancel', async (ctx) => {
    const lang = await userLanguage(ctx);
    const cancellingReply = Boolean(ctx.session.reply);
    ctx.session.submit = undefined;
    ctx.session.reply = undefined;
    if (cancellingReply) {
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
    const lang = await userLanguage(ctx);
    await show(ctx, welcomeText(ctx, lang), await mainMenu(lang, isStaff(ctx)), true);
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
    await show(ctx, welcomeText(ctx, lang), await mainMenu(lang, isStaff(ctx)), true);
  });

  // 🔕 under a new-confession message. That message keeps its confession and buttons;
  // the notifications screen arrives as a new message, with the way to turn them back on.
  bot.action('alerts:off', async (ctx) => {
    const lang = await setAlerts(ctx, false);
    await ack(ctx, tr(lang).toasts.alertsOff);
    await ctx.reply(tr(lang).notifications(false), { parse_mode: 'Markdown', ...alertsKeyboard(lang, false) });
  });

  // The switch on the notifications screen: saves the choice and redraws the screen in place.
  bot.action(/^alerts:(on|off):screen$/, async (ctx) => {
    const on = ctx.match[1] === 'on';
    const lang = await setAlerts(ctx, on);
    await ack(ctx, on ? tr(lang).toasts.alertsOn : tr(lang).toasts.alertsOff);
    await show(ctx, tr(lang).notifications(on), alertsKeyboard(lang, on), true);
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
    if (!isStaff(ctx)) {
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
