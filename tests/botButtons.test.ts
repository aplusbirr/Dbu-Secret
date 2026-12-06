import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Telegram } from 'telegraf';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), upsert: vi.fn() },
  category: { findMany: vi.fn(), findUnique: vi.fn() },
  confession: { create: vi.fn(), findUnique: vi.fn(), count: vi.fn() },
  report: { count: vi.fn() },
  comment: { create: vi.fn(), count: vi.fn() },
  $queryRaw: vi.fn(),
  createPublishedConfession: vi.fn(),
  createPendingConfession: vi.fn(),
  readAutoPublish: vi.fn(),
}));
vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: prismaMock.createPublishedConfession,
  createPendingConfession: prismaMock.createPendingConfession,
  readAutoPublish: prismaMock.readAutoPublish,
}));

import { createBot, syncBotMenu } from '../apps/bot/src/index';
import { memoryStorage } from '../apps/bot/src/storage';

type Button = { text: string; callback_data?: string; url?: string; web_app?: { url: string } };
type ApiCall = { method: string; payload: Record<string, any> };

const USER = { id: 7001, is_bot: false, first_name: 'Student' };
const BOT = { id: 9001, is_bot: true, first_name: 'DBU Secret' };
const CHAT = { id: 7001, type: 'private' as const, first_name: 'Student' };
const DRAFT = 'A complete confession ready for automatic publication.';
const CATEGORIES = [
  { id: 'cat-crush', slug: 'crush', nameEn: 'Crush', nameAm: 'የልብ ስሜት' },
  { id: 'cat-love', slug: 'love-relationships', nameEn: 'Love & Relationships', nameAm: 'ፍቅር' },
  { id: 'cat-friends', slug: 'friendship', nameEn: 'Friendship', nameAm: 'ጓደኝነት' },
  { id: 'cat-school', slug: 'school', nameEn: 'School', nameAm: 'ትምህርት' },
];

let calls: ApiCall[] = [];
let responses: Record<string, unknown> = {};
let failures: Record<string, Error> = {};

function messageUpdate(updateId: number, messageId: number, text: string) {
  // Telegraf recognises /commands by their bot_command entity, as Telegram sends it.
  const command = text.startsWith('/') ? (text.split(/\s/)[0] ?? '') : '';
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
      date: 1,
      chat: CHAT,
      from: USER,
      text,
      ...(command ? { entities: [{ type: 'bot_command', offset: 0, length: command.length }] } : {}),
    },
  };
}

/** A tap on a bot message; replyToText makes that message a reply to the user's draft. */
function callbackUpdate(updateId: number, messageId: number, data: string, replyToText?: string) {
  return {
    update_id: updateId,
    callback_query: {
      id: `callback-${updateId}`,
      from: USER,
      chat_instance: 'private-chat',
      message: {
        message_id: messageId,
        date: 1,
        chat: CHAT,
        from: BOT,
        text: 'Previous screen',
        ...(replyToText
          ? { reply_to_message: { message_id: messageId - 1, date: 1, chat: CHAT, from: USER, text: replyToText } }
          : {}),
      },
      data,
    },
  };
}

type BotOptions = NonNullable<Parameters<typeof createBot>[1]>;

function newBot(options?: BotOptions) {
  const bot = createBot('123456:TEST_token', options);
  bot.botInfo = { id: BOT.id, is_bot: true, first_name: BOT.first_name, username: 'test_bot' } as never;
  return bot;
}

function last(method: string): ApiCall {
  const call = [...calls].reverse().find((c) => c.method === method);
  if (!call) throw new Error(`No ${method} call was made`);
  return call;
}

function keyboard(call: ApiCall): Button[][] {
  // Telegraf adds a `hide` flag to every button (Telegram ignores it); compare without it.
  return call.payload.reply_markup.inline_keyboard.map((row: Array<Button & { hide?: boolean }>) =>
    row.map(({ hide: _hide, ...button }) => button));
}

function labels(call: ApiCall): string[][] {
  return keyboard(call).map((row) => row.map((button) => button.text));
}

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  responses = {};
  failures = {};
  vi.spyOn(Telegram.prototype, 'callApi').mockImplementation((async (method: string, payload: unknown) => {
    calls.push({ method, payload: payload as Record<string, any> });
    const failure = failures[method];
    if (failure) throw failure;
    return responses[method] ?? {};
  }) as never);
  vi.stubEnv('ADMIN_TELEGRAM_IDS', '');
  vi.stubEnv('VITE_ADMIN_IDS', '');
  vi.stubEnv('MINIAPP_URL', 'https://app.example/');
  prismaMock.user.findUnique.mockResolvedValue({ language: 'en' });
  prismaMock.user.upsert.mockResolvedValue({ id: 'user-1', isBanned: false, language: 'en' });
  prismaMock.$queryRaw.mockResolvedValue([]);
  prismaMock.category.findMany.mockResolvedValue(CATEGORIES);
  prismaMock.comment.count.mockResolvedValue(0);
  prismaMock.category.findUnique.mockImplementation(async ({ where }: { where: { slug: string } }) =>
    CATEGORIES.find((category) => category.slug === where.slug) ?? null);
  prismaMock.createPublishedConfession.mockResolvedValue({
    confession: { id: 'confession-123456' },
    number: 42,
  });
  prismaMock.createPendingConfession.mockResolvedValue({ confession: { id: '3f2a9c1e-0000-4000-8000-000000000001' } });
  // Most of these tests follow a post going live; the Auto-post off cases switch it off.
  prismaMock.readAutoPublish.mockResolvedValue(true);
  prismaMock.confession.count.mockResolvedValue(5);
  prismaMock.report.count.mockResolvedValue(2);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('bot buttons', () => {
  it('opens with the app first, then writing, then paired secondary actions', async () => {
    const bot = newBot();
    await bot.handleUpdate(messageUpdate(1, 1, '/start') as never);

    const welcome = last('sendMessage');
    expect(labels(welcome)).toEqual([
      ['✨ Open DBU Secret'],
      ['✍️ Write a confession'],
      ['🔒 Privacy', '❓ Help'],
      ['📣 Channel', '🌐 አማርኛ'],
    ]);
    expect(keyboard(welcome)[0]?.[0]?.web_app).toEqual({ url: 'https://app.example/' });
    expect(keyboard(welcome)[1]?.[0]?.web_app).toEqual({ url: 'https://app.example/?compose=write' });
    expect(keyboard(welcome)[2]?.[0]?.web_app).toEqual({ url: 'https://app.example/?tab=profile&view=privacy' });
    expect(keyboard(welcome)[2]?.[1]?.web_app).toEqual({ url: 'https://app.example/?tab=profile&view=rules' });
    expect(keyboard(welcome)[3]?.[0]?.web_app).toEqual({ url: 'https://app.example/?tab=feed' });
    // Switches the bot itself in place (handled below), rather than only opening the app in Amharic.
    expect(keyboard(welcome)[3]?.[1]).toEqual({ text: '🌐 አማርኛ', callback_data: 'lang' });
  });

  it('calls the Amharic write button "write a confession", not "write a notification"', async () => {
    prismaMock.user.upsert.mockResolvedValue({ id: 'user-1', isBanned: false, language: 'am' });
    const bot = newBot();
    await bot.handleUpdate(messageUpdate(1, 1, '/start') as never);

    expect(labels(last('sendMessage'))[1]).toEqual(['✍️ ምስጢር ጻፍ']);
  });

  it('uses the saved button labels and visibility in the Telegram welcome menu', async () => {
    const config = {
      buttons: [
        { id: 'open', enabled: true, labelEn: 'Open stories', labelAm: 'ታሪኮችን ክፈት' },
        { id: 'write', enabled: true, labelEn: 'Share privately', labelAm: 'በስም-አልባ አጋራ' },
        { id: 'privacy', enabled: false, labelEn: 'Privacy', labelAm: 'ግላዊነት' },
        { id: 'help', enabled: true, labelEn: 'Support', labelAm: 'እገዛ' },
        { id: 'channel', enabled: true, labelEn: 'Updates', labelAm: 'ዜና' },
        { id: 'language', enabled: true, labelEn: 'Switch language', labelAm: 'ቋንቋ ቀይር' },
      ],
    };
    prismaMock.$queryRaw.mockResolvedValue([{ config }]);
    const bot = newBot();
    await bot.handleUpdate(messageUpdate(1, 1, '/start') as never);

    expect(labels(last('sendMessage'))).toEqual([
      ['Open stories'],
      ['Share privately'],
      ['Support'],
      ['Updates', 'Switch language'],
    ]);
  });

  it('shows a placeholder in the message box when asking for a confession', async () => {
    const bot = newBot();
    await bot.handleUpdate(messageUpdate(1, 1, '/submit') as never);

    expect(last('sendMessage').payload.reply_markup).toEqual({
      force_reply: true,
      input_field_placeholder: 'Type your confession…',
    });
  });

  it('pairs categories two per row with their app emoji, and ends with Skip and Cancel', async () => {
    const bot = newBot();
    await bot.handleUpdate(messageUpdate(1, 1, '/submit') as never);
    await bot.handleUpdate(messageUpdate(2, 2, DRAFT) as never);

    expect(labels(last('sendMessage'))).toEqual([
      ['💌 Love & Relationships'],
      ['💘 Crush', '🤝 Friendship'],
      ['📚 School'],
      ['⏭️ Skip', '✖️ Cancel'],
    ]);
  });

  it('turns the category picker into the review instead of sending another message', async () => {
    const bot = newBot();
    await bot.handleUpdate(messageUpdate(1, 1, '/submit') as never);
    await bot.handleUpdate(messageUpdate(2, 2, DRAFT) as never);
    calls = [];

    await bot.handleUpdate(callbackUpdate(3, 3, 'cat:crush', DRAFT) as never);

    expect(calls.map((call) => call.method)).not.toContain('sendMessage');
    const review = last('editMessageText');
    expect(review.payload.message_id).toBe(3);
    expect(review.payload.text).toContain('Category: 💘 Crush');
    expect(keyboard(review)).toEqual([
      [{ text: '✅ Publish confession', callback_data: 'confession:confirm:crush' }],
      [
        { text: '🏷️ Change category', callback_data: 'confession:category' },
        { text: '✏️ Edit text', callback_data: 'confession:edit' },
      ],
      [{ text: '✖️ Cancel', callback_data: 'confession:cancel' }],
    ]);
  });

  it('reopens the picker on the same message when the category is changed', async () => {
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'confession:category', DRAFT) as never);

    const picker = last('editMessageText');
    expect(picker.payload.message_id).toBe(5);
    expect(picker.payload.text).toBe('Select the category that best fits your confession, or choose Skip.');
    expect(labels(picker).at(-1)).toEqual(['⏭️ Skip', '✖️ Cancel']);
  });

  it('submits from the review even after a restart cleared the session', async () => {
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);

    expect(prismaMock.createPublishedConfession).toHaveBeenCalledWith({
      content: DRAFT,
      language: 'en',
      authorId: 'user-1',
      categoryId: 'cat-crush',
    });
    expect(labels(last('editMessageText'))).toEqual([['✨ Open DBU Secret'], ['✍️ Write another']]);
    expect(keyboard(last('editMessageText'))[0]?.[0]?.web_app).toEqual({ url: 'https://app.example/?post=42' });
  });

  it('publishes one confession when Publish is tapped twice', async () => {
    let finishSaving: (value: { confession: { id: string }; number: number }) => void = () => {};
    prismaMock.createPublishedConfession.mockImplementation(
      () => new Promise((resolve) => {
        finishSaving = resolve;
      }),
    );
    const bot = newBot();

    const firstTap = bot.handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);
    await vi.waitFor(() => expect(prismaMock.createPublishedConfession).toHaveBeenCalledTimes(1));
    await bot.handleUpdate(callbackUpdate(2, 5, 'confession:confirm:crush', DRAFT) as never);
    expect(last('answerCallbackQuery').payload.text).toBe('⏳ Sending…');

    finishSaving({ confession: { id: 'confession-123456' }, number: 42 });
    await firstTap;
    await bot.handleUpdate(callbackUpdate(3, 5, 'confession:confirm:crush', DRAFT) as never);

    expect(prismaMock.createPublishedConfession).toHaveBeenCalledTimes(1);
    expect(last('answerCallbackQuery').payload.text).toBe('✅ Already sent');
  });

  it('leaves a way to start again after cancelling', async () => {
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'confession:cancel', DRAFT) as never);

    const cancelled = last('editMessageText');
    expect(cancelled.payload.text).toBe('Submission cancelled. Nothing was sent.');
    expect(keyboard(cancelled)).toEqual([[
      { text: '✍️ Start again', callback_data: 'write' },
      { text: '🏠 Menu', callback_data: 'menu' },
    ]]);
    expect(prismaMock.createPublishedConfession).not.toHaveBeenCalled();
  });

  it('switches language on the same menu and confirms with a toast', async () => {
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'lang') as never);

    expect(prismaMock.user.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: { language: 'am' } }));
    expect(last('answerCallbackQuery').payload.text).toBe('ቋንቋው ወደ አማርኛ ተቀይሯል።');
    expect(calls.map((call) => call.method)).not.toContain('sendMessage');
    expect(labels(last('editMessageText'))).toEqual([
      ['✨ DBU Secret ክፈት'],
      ['✍️ ምስጢር ጻፍ'],
      ['🔒 ግላዊነት', '❓ እገዛ'],
      ['📣 ቻናል', '🌐 English'],
    ]);
  });

  it('welcomes a new student in Amharic when their Telegram is in Amharic', async () => {
    const bot = newBot();
    const start = messageUpdate(1, 1, '/start');
    start.message.from = { ...USER, language_code: 'am' } as typeof USER;
    await bot.handleUpdate(start as never);

    expect(prismaMock.user.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: {},
      create: { telegramId: USER.id, language: 'am' },
    }));
  });

  it('posts a reply that was started on another server', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({
      id: 'confession-123456',
      status: 'published',
      confessionNumber: 7,
      author: { id: 'author-1', telegramId: 5555n, language: 'en' },
    });
    prismaMock.comment.create.mockResolvedValue({ id: 'comment-1' });
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, 'reply:confession-123456') as never);

    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'Thanks for sharing this.') as never);

    expect(prismaMock.comment.create).toHaveBeenCalledWith({
      data: {
        confessionId: 'confession-123456',
        authorId: 'user-1',
        content: 'Thanks for sharing this.',
        parentId: null,
        replyToId: null,
        asConfessor: false,
      },
      select: { id: true },
    });
  });

  it('creates one confession when Submit is tapped twice on two servers', async () => {
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);

    await newBot({ storage: shared }).handleUpdate(callbackUpdate(2, 5, 'confession:confirm:crush', DRAFT) as never);

    expect(prismaMock.createPublishedConfession).toHaveBeenCalledTimes(1);
    expect(last('answerCallbackQuery').payload.text).toBe('✅ Already sent');
  });

  it('lets Publish be tapped again when the first try failed', async () => {
    prismaMock.createPublishedConfession.mockRejectedValueOnce(new Error('connection lost'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bot = newBot();

    await bot.handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);
    await bot.handleUpdate(callbackUpdate(2, 5, 'confession:confirm:crush', DRAFT) as never);

    expect(prismaMock.createPublishedConfession).toHaveBeenCalledTimes(2);
    expect(labels(last('editMessageText'))).toEqual([['✨ Open DBU Secret'], ['✍️ Write another']]);
    error.mockRestore();
  });

  it('explains a posting limit and keeps the draft, so Publish works once the wait is over', async () => {
    prismaMock.createPublishedConfession.mockRejectedValueOnce(
      Object.assign(new Error('Posting limit reached.'), { name: 'PostingLimitError', limit: 'burst', max: 3, minutes: 10 }),
    );
    const bot = newBot();

    await bot.handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);
    expect(last('sendMessage').payload.text).toContain('3 confessions in the last 10 minutes');

    await bot.handleUpdate(callbackUpdate(2, 5, 'confession:confirm:crush', DRAFT) as never);
    expect(prismaMock.createPublishedConfession).toHaveBeenCalledTimes(2);
    expect(last('editMessageText').payload.text).toContain('#0042 is now live in the feed');
  });

  it('names the daily posting limit in the chat', async () => {
    prismaMock.createPublishedConfession.mockRejectedValueOnce(
      Object.assign(new Error('Posting limit reached.'), { name: 'PostingLimitError', limit: 'daily', max: 10, minutes: 24 * 60 }),
    );

    await newBot().handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);

    expect(last('sendMessage').payload.text).toContain('10 confessions in the last 24 hours');
  });

  it('opens Privacy in place with a way back to the menu', async () => {
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'privacy') as never);

    const privacy = last('editMessageText');
    expect(privacy.payload.text).toContain('Privacy and anonymity');
    expect(keyboard(privacy)).toEqual([[
      { text: '◀️ Back', callback_data: 'menu' },
      { text: '✍️ Write a confession', callback_data: 'write' },
    ]]);

    await bot.handleUpdate(callbackUpdate(2, 5, 'menu') as never);
    expect(labels(last('editMessageText'))[0]).toEqual(['✨ Open DBU Secret']);
  });

  it('sends the screen as a new message when the old one cannot be edited', async () => {
    failures.editMessageText = new Error("400: Bad Request: message can't be edited");
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'help') as never);

    expect(last('sendMessage').payload.text).toContain('DBU Secret — Help');
  });

  it('ignores a repeated tap on the screen that is already showing', async () => {
    failures.editMessageText = new Error('400: Bad Request: message is not modified');
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'privacy') as never);

    expect(calls.map((call) => call.method)).not.toContain('sendMessage');
  });

  it('still acts on a tap that is too old to answer', async () => {
    failures.answerCallbackQuery = new Error('400: Bad Request: query is too old and response timeout expired');
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'write') as never);

    expect(last('sendMessage').payload.text).toContain('Please send your confession');
  });

  it("lets a confession's author reply to a new comment or open it in the app", async () => {
    prismaMock.confession.findUnique.mockResolvedValue({
      id: 'confession-123456',
      status: 'published',
      confessionNumber: 7,
      author: { id: 'author-1', telegramId: 5555n, language: 'en' },
    });
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'reply:confession-123456') as never);
    expect(last('sendMessage').payload.reply_markup).toEqual({
      force_reply: true,
      input_field_placeholder: 'Write your comment…',
    });

    await bot.handleUpdate(messageUpdate(2, 6, 'Thanks for sharing this.') as never);

    const sent = calls.filter((call) => call.method === 'sendMessage');
    const posted = sent.find((call) => String(call.payload.text).includes('has been posted'));
    const alert = sent.find((call) => call.payload.chat_id === '5555');
    expect(posted && keyboard(posted)).toEqual([[
      { text: '👀 View in the app', web_app: { url: 'https://app.example/?post=7' } },
    ]]);
    expect(alert && keyboard(alert)).toEqual([[
      { text: '💬 Reply', callback_data: 'reply:confession-123456' },
      { text: '👀 View comments', web_app: { url: 'https://app.example/?post=7' } },
    ]]);
  });
});

describe('new-confession messages', () => {
  it('shows on /notifications what always arrives, with a switch for new-confession messages', async () => {
    const bot = newBot();
    await bot.handleUpdate(messageUpdate(1, 5, '/notifications') as never);

    const screen = last('sendMessage');
    expect(screen.payload.parse_mode).toBe('Markdown');
    expect(screen.payload.text).toContain('About your own confessions — always on');
    expect(screen.payload.text).toContain('New confessions — 🔔 *On*');
    expect(screen.payload.text).not.toContain('blocking the bot');
    expect(keyboard(screen)).toEqual([
      [{ text: '🔕 Turn off new confessions', callback_data: 'alerts:off:screen' }],
      [{ text: '🏠 Menu', callback_data: 'menu' }, { text: '✍️ Write a confession', callback_data: 'write' }],
    ]);
  });

  it('turns them off from the 🔕 button on a new-confession message, and leaves that message as it was', async () => {
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'alerts:off') as never);

    expect(prismaMock.user.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { telegramId: USER.id },
      update: { notifyNewConfessions: false },
    }));
    expect(last('answerCallbackQuery').payload.text).toBe('🔕 New-confession messages turned off');
    expect(calls.map((call) => call.method)).not.toContain('editMessageText');
    const screen = last('sendMessage');
    expect(screen.payload.text).toContain('New confessions — 🔕 *Off*');
    expect(keyboard(screen)[0]).toEqual([{ text: '🔔 Turn on new confessions', callback_data: 'alerts:on:screen' }]);
  });

  it('flips the switch on the notifications screen in place, in the student’s language', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ language: 'am', notifyNewConfessions: false });
    const bot = newBot();
    await bot.handleUpdate(callbackUpdate(1, 5, 'alerts:on:screen') as never);

    expect(prismaMock.user.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: { notifyNewConfessions: true } }));
    expect(last('answerCallbackQuery').payload.text).toBe('🔔 የአዲስ ምስጢር ማሳወቂያዎች በርተዋል');
    expect(calls.map((call) => call.method)).not.toContain('sendMessage');
    const screen = last('editMessageText');
    expect(screen.payload.text).toContain('አዲስ ምስጢሮች — 🔔 *በርቷል*');
    expect(keyboard(screen)[0]).toEqual([{ text: '🔕 የአዲስ ምስጢር ማሳወቂያ አጥፋ', callback_data: 'alerts:off:screen' }]);
  });
});

describe('staff on Telegram', () => {
  const CONSOLE = 'https://admin.example/admin';
  const section = (name: string) => `${CONSOLE}?section=${name}`;

  beforeEach(() => {
    vi.stubEnv('ADMIN_TELEGRAM_IDS', String(USER.id));
    vi.stubEnv('ADMIN_URL', CONSOLE);
  });

  it('shows an admin every console section with live counts', async () => {
    await newBot().handleUpdate(messageUpdate(1, 1, '/admin') as never);

    const staff = last('sendMessage');
    expect(staff.payload.text).toContain('Staff console');
    expect(staff.payload.text).toContain('*5* waiting for review');
    expect(staff.payload.text).toContain('*2* open reports');
    expect(prismaMock.confession.count).toHaveBeenCalledWith({
      where: { status: { in: ['pending', 'under_review', 'revision_requested'] } },
    });
    expect(keyboard(staff)).toEqual([
      [{ text: '📊 Overview', url: section('overview') }, { text: '📋 Review queue · 5', url: section('queue') }],
      [{ text: '🚩 Reports · 2', url: section('reports') }, { text: '🗂 History', url: section('history') }],
      [{ text: '💬 Replies', url: section('replies') }, { text: '👥 Users', url: section('users') }],
      [{ text: '📣 Broadcast', url: section('broadcast') }, { text: '🔘 Bot buttons', url: section('buttons') }],
      [{ text: '🧑‍💼 Staff accounts', url: section('staff') }, { text: '⚡ Auto-post · On', url: section('autopost') }],
    ]);
  });

  it('shows the Auto-post state in the staff console', async () => {
    prismaMock.readAutoPublish.mockResolvedValue(false);
    await newBot().handleUpdate(messageUpdate(1, 1, '/admin') as never);

    const staff = last('sendMessage');
    expect(staff.payload.text).toContain('Auto-post: *Off*');
    expect(keyboard(staff).at(-1)).toEqual([
      { text: '🧑‍💼 Staff accounts', url: section('staff') },
      { text: '⏸ Auto-post · Off', url: section('autopost') },
    ]);
  });

  it('answers /admin from anyone else with the normal help', async () => {
    vi.stubEnv('ADMIN_TELEGRAM_IDS', '9999');
    await newBot().handleUpdate(messageUpdate(1, 1, '/admin') as never);

    const reply = last('sendMessage');
    expect(reply.payload.text).toContain('/start');
    expect(JSON.stringify(reply.payload)).not.toContain('section=');
    expect(prismaMock.confession.count).not.toHaveBeenCalled();
  });

  it("adds a Staff console row to an admin's own menu, which opens the sections in place", async () => {
    const bot = newBot();
    await bot.handleUpdate(messageUpdate(1, 1, '/start') as never);
    expect(labels(last('sendMessage')).at(-1)).toEqual(['🛡️ Staff console']);
    expect(keyboard(last('sendMessage')).at(-1)).toEqual([{ text: '🛡️ Staff console', callback_data: 'admin' }]);

    await bot.handleUpdate(callbackUpdate(2, 5, 'admin') as never);
    const staff = last('editMessageText');
    expect(staff.payload.text).toContain('Staff console');
    expect(labels(staff).at(-1)).toEqual(['◀️ Back']);
    expect(keyboard(staff).at(-1)).toEqual([{ text: '◀️ Back', callback_data: 'menu' }]);
  });

  it('keeps the Staff console row out of everyone else’s menu', async () => {
    vi.stubEnv('ADMIN_TELEGRAM_IDS', '9999');
    await newBot().handleUpdate(messageUpdate(1, 1, '/start') as never);

    expect(labels(last('sendMessage')).flat()).not.toContain('🛡️ Staff console');
  });

  it('passes newly published confessions to the notification handler', async () => {
    const onConfessionPublished = vi.fn();
    await newBot({ onConfessionPublished }).handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);

    expect(onConfessionPublished).toHaveBeenCalledWith({
      confessionId: 'confession-123456',
      number: 42,
      content: DRAFT,
      categoryEn: 'Crush',
      categoryAm: 'የልብ ስሜት',
      authorTelegramId: BigInt(USER.id),
    });
  });

  it('confirms immediate publication with a direct link to the confession', async () => {
    await newBot().handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);

    const confirmation = last('editMessageText');
    expect(confirmation.payload.text).toContain('#0042 is now live in the feed');
    expect(keyboard(confirmation)[0]?.[0]?.web_app).toEqual({ url: 'https://app.example/?post=42' });
  });
});

describe('Auto-post off', () => {
  beforeEach(() => {
    prismaMock.readAutoPublish.mockResolvedValue(false);
  });

  async function reviewDraft(bot: ReturnType<typeof newBot>) {
    await bot.handleUpdate(messageUpdate(1, 1, '/submit') as never);
    await bot.handleUpdate(messageUpdate(2, 2, DRAFT) as never);
    await bot.handleUpdate(callbackUpdate(3, 3, 'cat:crush', DRAFT) as never);
  }

  it('asks for review on the review screen while Auto-post is off', async () => {
    const bot = newBot();
    await reviewDraft(bot);

    expect(keyboard(last('editMessageText'))[0]).toEqual([
      { text: '✅ Submit for review', callback_data: 'confession:confirm:crush' },
    ]);
  });

  it('holds the confession for approval and says so', async () => {
    const onConfessionPublished = vi.fn();
    const onConfessionSubmitted = vi.fn();
    const bot = newBot({ onConfessionPublished, onConfessionSubmitted });
    await reviewDraft(bot);

    await bot.handleUpdate(callbackUpdate(4, 3, 'confession:confirm:crush', DRAFT) as never);

    expect(prismaMock.createPendingConfession).toHaveBeenCalledWith({
      content: DRAFT,
      language: 'en',
      authorId: 'user-1',
      categoryId: 'cat-crush',
    });
    expect(prismaMock.createPublishedConfession).not.toHaveBeenCalled();
    expect(onConfessionSubmitted).toHaveBeenCalledWith('3f2a9c1e-0000-4000-8000-000000000001');
    expect(onConfessionPublished).not.toHaveBeenCalled();
    const confirmation = last('editMessageText');
    expect(confirmation.payload.text).toContain('Submission received');
    expect(confirmation.payload.text).toContain('reviewed before publication');
  });

  it('names the review button when a waiting post hits the posting limit', async () => {
    prismaMock.createPendingConfession.mockRejectedValueOnce(
      Object.assign(new Error('Posting limit reached.'), { name: 'PostingLimitError', limit: 'burst', max: 3, minutes: 10 }),
    );

    await newBot().handleUpdate(callbackUpdate(1, 5, 'confession:confirm:crush', DRAFT) as never);

    expect(last('sendMessage').payload.text).toContain('tap ✅ Submit for review again');
  });

  it('decides at the moment of sending, not when the review was shown', async () => {
    prismaMock.readAutoPublish.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const bot = newBot();
    await reviewDraft(bot);
    expect(keyboard(last('editMessageText'))[0]?.[0]?.text).toBe('✅ Publish confession');

    await bot.handleUpdate(callbackUpdate(4, 3, 'confession:confirm:crush', DRAFT) as never);

    expect(prismaMock.createPendingConfession).toHaveBeenCalled();
    expect(prismaMock.createPublishedConfession).not.toHaveBeenCalled();
  });
});

describe('syncBotMenu', () => {
  it('registers the commands and adds an Open button in place of the default menu', async () => {
    responses.getChatMenuButton = { type: 'commands' };
    await syncBotMenu(new Telegram('123456:TEST_token') as never);

    const commandCalls = calls.filter((call) => call.method === 'setMyCommands');
    expect(commandCalls.map((call) => call.payload.language_code)).toEqual([undefined, 'am']);
    expect(commandCalls[0]?.payload.commands.map((c: { command: string }) => c.command)).toEqual([
      'start', 'submit', 'privacy', 'notifications', 'name', 'cancel', 'help',
    ]);
    expect(last('setChatMenuButton').payload.menu_button).toEqual({
      type: 'web_app',
      text: 'Open',
      web_app: { url: 'https://app.example/' },
    });
  });

  it('keeps a menu button that was set up in BotFather', async () => {
    responses.getChatMenuButton = { type: 'web_app', text: 'Play', web_app: { url: 'https://elsewhere.example/' } };
    await syncBotMenu(new Telegram('123456:TEST_token') as never);

    expect(calls.map((call) => call.method)).not.toContain('setChatMenuButton');
  });

  it('only warns when Telegram rejects the update', async () => {
    failures.setMyCommands = new Error('401: Unauthorized');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(syncBotMenu(new Telegram('123456:TEST_token') as never)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
