import { Telegraf, Markup, session, Context } from 'telegraf';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '@dbu/database';
import { anonymousNameFor } from '@dbu/shared';

const MIN_LEN = 10;
const DEFAULT_MINIAPP_URL = 'https://dbu-secret-bot.vercel.app/';

interface SubmitState {
  content?: string;
  language?: 'en' | 'am';
}

interface SessionData {
  submit?: SubmitState;
}

interface Ctx extends Context {
  session: SessionData;
}

type Lang = 'en' | 'am';

function tr(lang: Lang) {
  const en = {
    welcome: (name: string) => [
      `*DBU Secret* (@dbusecretbot)`,
      `_Say it. Nobody knows it was you._`,
      ``,
      `You are posting as *${name}* — a random name that is never linked to your Telegram account.`,
      ``,
      `Use the buttons below to write a confession or open the Mini App to read today's feed.`,
    ].join('\n'),
    submitPrompt: `✍️ Send your confession in one message. You can write as much as you need (at least ${MIN_LEN} characters).\n\n/cancel to stop.`,
    tooShort: `A confession needs at least ${MIN_LEN} characters. Try again, or /cancel.`,
    categoryPrompt: `Choose a category, or skip it.`,
    received: (ref: string) => `✅ Received — reference *${ref}*\n\nOur reviewers will look at it before it appears in the channel. You stay anonymous.`,
    notAllowed: `You can't submit right now. If you think this is a mistake, contact the moderation team.`,
    cancelled: `Cancelled. Send /start whenever you want to begin again.`,
    name: (name: string) => `Your anonymous name is *${name}*.\n\nIt is generated on this device and cannot be traced back to your Telegram account.`,
    privacy: [
      `*Privacy*`,
      `· Moderation staff see a confession only after it is queued; they never see your Telegram name.`,
      `· We never publish your username, photo or phone number.`,
      `· Confessions are stored until deleted by the moderation policy.`,
    ].join('\n'),
    help: [
      `*DBU Secret — commands*`,
      `/start — welcome and menu`,
      `/submit — write a confession`,
      `/name — your anonymous name`,
      `/notifications — what this bot messages you about`,
      `/privacy — how anonymity works`,
      `/cancel — stop the current confession`,
      `/lang_en · /lang_am — language`,
    ].join('\n'),
    language: (l: Lang) => (l === 'am' ? `ቋንቋ ወደ አማርኛ ተቀይሯል።` : `Language set to English.`),
    notifications: [
      `*Notifications from this bot*`,
      `I message you here — never in the channel — when:`,
      `· your confession reaches the review queue,`,
      `· a moderator publishes it or sends it back,`,
      `· someone replies to a confession you wrote.`,
      `· a new confession is published (breaking-news alert).`,
      ``,
      `Replies never show who answered, and nothing here reveals your Telegram name. Block this bot whenever you want the messages to stop.`,
    ].join('\n'),
  };
  const am = {
    welcome: (name: string) => [
      `*ደብረ ብርሃን ምስጢሮች*`,
      `_በራስህ ስም ሳይሆን ተናገር።_`,
      ``,
      `በ*${name}* ስም ትጽፋለህ — ከቴሌግራም መለያህ ጋር የማይገናኝ በዘፈቀደ የተመረጠ ስም።`,
      ``,
      `ከታች ያሉትን ቁልፎች በመጠቀም ምስጢርህን ጻፍ ወይም ሚኒ አፕን ከፍተህ የዛሬውን አንብብ።`,
    ].join('\n'),
    submitPrompt: `✍️ ማሳወቂያህን በአንድ መልእክት ላክ። የሚፈልገውን ያህል መጻፍ ትችላለህ (ቢያንስ ${MIN_LEN} ፊደላት)።\n\nለማቋረጥ /cancel።`,
    tooShort: `ማሳወቂያ ቢያንስ ${MIN_LEN} ፊደላት ይፈልጋል። እንደገና ሞክር ወይም /cancel።`,
    categoryPrompt: `ምድብ ምረጥ ወይም ዝለል።`,
    received: (ref: string) => `✅ ደርሷል — ማጣቀሻ *${ref}*\n\nከመታተሙ በፊት ገምጋሚዎች ይመለከቱታል። ማንነትህ ተጠብቆ ይቆያል።`,
    notAllowed: `አሁን ማሳወቂያ መላክ አትችልም። ስህተት ከሆነ የግምገማ ቡድኑን ያግኙ።`,
    cancelled: `ተሰርዟል። እንደገና ለመጀመር /start ላክ።`,
    name: (name: string) => `የአንተ ስም-አልባ ስም *${name}* ነው።\n\nከቴሌግራም መለያህ ጋር ሊገናኝ አይችልም።`,
    privacy: [
      `*ግላዊነት*`,
      `· ገምጋሚዎች የቴሌግራም ስምህን አያዩም።`,
      `· የተጠቃሚ ስም፣ ፎቶ ወይም ስልክ ቁጥር አንገልጽም።`,
      `· ማሳወቂያዎች በግምገማ መመሪያው መሠረት ይቀመጣሉ።`,
    ].join('\n'),
    help: [
      `*ደብረ ብርሃን ምስጢሮች — ትዕዛዞች*`,
      `/start — መግቢያና ምናሌ`,
      `/submit — ማሳወቂያ ጻፍ`,
      `/name — ስም-አልባ ስምህ`,
      `/notifications — ቦቱ ስለሚልካቸው መልእክቶች`,
      `/privacy — ማንነት እንዴት እንደሚጠበቅ`,
      `/cancel — መጻፍ አቁም`,
      `/lang_en · /lang_am — ቋንቋ`,
    ].join('\n'),
    language: (l: Lang) => (l === 'am' ? `ቋንቋ ወደ አማርኛ ተቀይሯል።` : `Language set to English.`),
    notifications: [
      `*የዚህ ቦት ማሳወቂያዎች*`,
      `እዚህ ብቻ እነግርሃለሁ — በቻናሉ ውስጥ አይደለም፦`,
      `· ማሳወቂያህ ወደ ግምገማ ሰልፍ ሲገባ፣`,
      `· ገምጋሚ ሲያትም ወይም መልሶ ሲልክ፣`,
      `· አንድ ሰው ለጻፍከው ማሳወቂያ ሲመልስ።`,
      `· አዲስ ምስጢር ሲታተም (አስቸኳይ ዜና)።`,
      ``,
      `መልሶች ማን እንደመለሰ አያሳዩም፣ እዚህም የቴሌግራም ስምህ አይታይም። መልእክቶቹን ማቆም ስትፈልግ ቦቱን አግድ።`,
    ].join('\n'),
  };
  return lang === 'am' ? am : en;
}

function mainMenu(lang: Lang) {
  const miniAppUrl = process.env.MINIAPP_URL?.trim() || DEFAULT_MINIAPP_URL;
  const rows = [
    [Markup.button.webApp(lang === 'am' ? '✨ DBU Secret ክፈት' : '✨ Open DBU Secret', miniAppUrl)],
    [Markup.button.callback(lang === 'am' ? '✍️ ማሳወቂያ ጻፍ' : '✍️ Write a confession', 'write')],
    [
      Markup.button.url(lang === 'am' ? '📖 ቻናል' : '📖 Channel', process.env.TELEGRAM_CHANNEL_URL ?? 'https://t.me/dbuconfessions'),
      Markup.button.callback(lang === 'am' ? '🔒 ግላዊነት' : '🔒 Privacy', 'privacy'),
    ],
    [Markup.button.callback(lang === 'am' ? '🌐 English' : '🌐 አማርኛ', 'lang')],
  ];
  return Markup.inlineKeyboard(rows);
}

async function categoriesKeyboard(lang: Lang) {
  const categories = await prisma.category.findMany({ orderBy: { sortOrder: 'asc' } });
  const rows = categories.map((category: { nameEn: string; nameAm: string; slug: string }) => [
    Markup.button.callback(lang === 'am' ? category.nameAm : category.nameEn, `cat:${category.slug}`),
  ]);
  rows.push([Markup.button.callback(lang === 'am' ? 'ዝለል' : 'Skip', 'cat:skip')]);
  return Markup.inlineKeyboard(rows);
}

export function createBot(token: string): Telegraf<Ctx> {
  const bot = new Telegraf<Ctx>(token);

  bot.use(session({ defaultSession: () => ({}) }));

  async function userLanguage(ctx: Ctx): Promise<Lang> {
    const existing = await prisma.user.findUnique({ where: { telegramId: ctx.from?.id ?? 0 } });
    return existing?.language === 'am' ? 'am' : 'en';
  }

  async function showWelcome(ctx: Ctx, lang: Lang) {
    const name = anonymousNameFor(ctx.from?.id ?? 0);
    const copy = tr(lang);
    await ctx.reply(copy.welcome(name), { parse_mode: 'Markdown', ...mainMenu(lang) });
  }

  async function startWriting(ctx: Ctx, lang: Lang) {
    ctx.session.submit = { language: lang };
    await ctx.reply(tr(lang).submitPrompt, Markup.forceReply());
  }

  bot.start(async (ctx) => {
    if (!ctx.from) return;
    const user = await prisma.user.upsert({
      where: { telegramId: ctx.from.id },
      update: {},
      create: { telegramId: ctx.from.id, language: 'en' },
    });
    const lang = user.language === 'am' ? 'am' : 'en';
    await showWelcome(ctx, lang);
  });

  bot.command('menu', async (ctx) => {
    const lang = await userLanguage(ctx);
    await showWelcome(ctx, lang);
  });

  bot.command('help', async (ctx) => {
    const lang = await userLanguage(ctx);
    await ctx.reply(tr(lang).help, { parse_mode: 'Markdown' });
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
    await ctx.reply(tr(lang).privacy, { parse_mode: 'Markdown' });
  });

  bot.command('notifications', async (ctx) => {
    const lang = await userLanguage(ctx);
    await ctx.reply(tr(lang).notifications, { parse_mode: 'Markdown' });
  });

  bot.command('cancel', async (ctx) => {
    const lang = await userLanguage(ctx);
    ctx.session.submit = undefined;
    await ctx.reply(tr(lang).cancelled);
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
    await ctx.answerCbQuery();
    const lang = await userLanguage(ctx);
    await startWriting(ctx, lang);
  });

  bot.action('privacy', async (ctx) => {
    await ctx.answerCbQuery();
    const lang = await userLanguage(ctx);
    await ctx.reply(tr(lang).privacy, { parse_mode: 'Markdown' });
  });

  bot.action('lang', async (ctx) => {
    const lang = (await userLanguage(ctx)) === 'am' ? 'en' : 'am';
    await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: { language: lang },
      create: { telegramId: ctx.from?.id ?? 0, language: lang },
    });
    await ctx.answerCbQuery();
    await ctx.reply(tr(lang).language(lang));
    await showWelcome(ctx, lang);
  });

  bot.action(/^cat:(.+)$/, async (ctx) => {
    const slug = ctx.match[1] ?? 'skip';
    const lang = await userLanguage(ctx);
    const state = ctx.session.submit;
    await ctx.answerCbQuery();

    const replyMessage =
      ctx.callbackQuery && 'message' in ctx.callbackQuery && ctx.callbackQuery.message && 'reply_to_message' in ctx.callbackQuery.message
        ? (ctx.callbackQuery.message.reply_to_message as { text?: string } | undefined)
        : undefined;
    const content = state?.content ?? replyMessage?.text?.trim();

    if (!content || content.length < MIN_LEN) {
      await ctx.reply(lang === 'am' ? 'ማሳወቂያህን ጽፈህ ላክ።' : 'Write your confession first, then send it as a message.');
      return;
    }

    const user = await prisma.user.upsert({
      where: { telegramId: ctx.from?.id ?? 0 },
      update: {},
      create: { telegramId: ctx.from?.id ?? 0, language: state?.language ?? lang },
    });
    if (user.isBanned) {
      ctx.session.submit = undefined;
      await ctx.reply(tr(lang).notAllowed);
      return;
    }

    const category = slug === 'skip'
      ? null
      : await prisma.category.findUnique({ where: { slug } });

    const confession = await prisma.confession.create({
      data: {
        content,
        language: state?.language ?? lang,
        status: 'pending',
        authorId: user.id,
        categoryId: category?.id,
      },
    });

    ctx.session.submit = undefined;
    await ctx.reply(tr(lang).received(confession.id.slice(0, 6).toUpperCase()), { parse_mode: 'Markdown' });

    const adminIds = (process.env.ADMIN_TELEGRAM_IDS ?? process.env.VITE_ADMIN_IDS ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter((v) => /^\d+$/.test(v));
    if (adminIds.length > 0) {
      const adminUrl = process.env.ADMIN_URL?.trim() || 'https://dbu-secret-bot.vercel.app/admin';
      const reviewUrl = new URL(adminUrl);
      reviewUrl.searchParams.set('review', confession.id);
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const snippet = esc(content.replace(/\s+/g, ' ').trim().slice(0, 200));
      const cat = esc(category?.nameEn ?? 'Other');
      const msg = `🛎️ <b>New confession waiting for review</b>\n\n<b>Topic:</b> ${cat}\n\n<i>“${snippet}”</i>`;
      await Promise.allSettled(
        adminIds.map((adminId) =>
          bot.telegram.sendMessage(adminId, msg, {
            parse_mode: 'HTML',
            ...Markup.inlineKeyboard([[Markup.button.url('Review & decide', reviewUrl.toString())]]),
          }),
        ),
      );
    }
  });

  bot.on('text', async (ctx) => {
    const lang = await userLanguage(ctx);
    const state = ctx.session.submit;
    const replyTo = 'reply_to_message' in ctx.message ? (ctx.message.reply_to_message as { from?: { is_bot?: boolean } } | undefined) : undefined;
    const isReplyToBot = Boolean(replyTo?.from?.is_bot);
    if (!state && !isReplyToBot) {
      await ctx.reply(tr(lang).help, { parse_mode: 'Markdown' });
      return;
    }

    const text = ctx.message.text.trim();
    const activeLang = state?.language ?? lang;
    if (text.length < MIN_LEN) {
      await ctx.reply(tr(activeLang).tooShort, Markup.forceReply());
      return;
    }

    if (state) state.content = text;
    await ctx.reply(tr(activeLang).categoryPrompt, {
      reply_parameters: { message_id: ctx.message.message_id },
      ...(await categoriesKeyboard(activeLang)),
    });
  });

  return bot;
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (process.env.TELEGRAM_BOT_TOKEN && !process.env.VERCEL && isDirectRun) {
  const bot = createBot(process.env.TELEGRAM_BOT_TOKEN);
  if (process.env.BOT_MODE === 'webhook' && process.env.WEBHOOK_URL) {
    bot.telegram.setWebhook(`${process.env.WEBHOOK_URL}/webhook`).then(() => {
      console.log('webhook set');
    });
  } else {
    bot.launch().then(() => console.log('bot polling started'));
  }
  process.once('SIGINT', () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));
} else if (!process.env.VERCEL && isDirectRun) {
  console.warn('TELEGRAM_BOT_TOKEN not set; bot not started.');
}
