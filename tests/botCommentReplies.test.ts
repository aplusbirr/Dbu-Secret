import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Telegram } from 'telegraf';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), upsert: vi.fn() },
  confession: { findUnique: vi.fn() },
  comment: { create: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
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

import { createBot } from '../apps/bot/src/index';
import { memoryStorage } from '../apps/bot/src/storage';

type ApiCall = { method: string; payload: Record<string, any> };

const USER = { id: 7001, is_bot: false, first_name: 'Student' };
const BOT = { id: 9001, is_bot: true, first_name: 'DBU Secret' };
const CHAT = { id: 7001, type: 'private' as const, first_name: 'Student' };
const CONFESSION = 'confession-1';
const ROOT = '11111111-1111-4111-8111-111111111111';
const COMMENT = '22222222-2222-4222-8222-222222222222';
const VISIBLE = {
  status: 'published',
  OR: [{ parentId: null }, { parent: { status: 'published' } }],
};

let calls: ApiCall[] = [];

function messageUpdate(updateId: number, messageId: number, text: string) {
  return { update_id: updateId, message: { message_id: messageId, date: 1, chat: CHAT, from: USER, text } };
}

function callbackUpdate(updateId: number, messageId: number, data: string) {
  return {
    update_id: updateId,
    callback_query: {
      id: `callback-${updateId}`,
      from: USER,
      chat_instance: 'private-chat',
      message: { message_id: messageId, date: 1, chat: CHAT, from: BOT, text: 'New reply to your comment' },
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

function sent(): ApiCall[] {
  return calls.filter((call) => call.method === 'sendMessage');
}

function confessionBy(authorId: string) {
  return { id: CONFESSION, status: 'published', confessionNumber: 7, author: { id: authorId, telegramId: 5555n, language: 'en' } };
}

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  vi.spyOn(Telegram.prototype, 'callApi').mockImplementation((async (method: string, payload: unknown) => {
    calls.push({ method, payload: payload as Record<string, any> });
    return {};
  }) as never);
  vi.stubEnv('ADMIN_TELEGRAM_IDS', '');
  vi.stubEnv('VITE_ADMIN_IDS', '');
  vi.stubEnv('MINIAPP_URL', 'https://app.example/');
  prismaMock.user.findUnique.mockResolvedValue({ language: 'en' });
  prismaMock.user.upsert.mockResolvedValue({ id: 'user-1', isBanned: false, language: 'en' });
  prismaMock.$queryRaw.mockResolvedValue([]);
  prismaMock.confession.findUnique.mockResolvedValue(confessionBy('author-1'));
  prismaMock.comment.findFirst.mockResolvedValue({
    id: COMMENT,
    parentId: ROOT,
    confessionId: CONFESSION,
    confession: { confessionNumber: 7 },
  });
  prismaMock.comment.create.mockResolvedValue({ id: 'new-reply' });
  prismaMock.comment.count.mockResolvedValue(0);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('replying to a comment from Telegram', () => {
  it('starts a reply to a comment', async () => {
    await newBot().handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);

    expect(prismaMock.comment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: COMMENT, ...VISIBLE, confession: { status: 'published' } },
    }));
    const prompt = sent().at(-1)!;
    expect(prompt.payload.text).toContain('💬 Replying to a comment on confession #0007');
    expect(prompt.payload.text).toContain('It will appear under that comment');
    expect(prompt.payload.reply_markup).toMatchObject({ force_reply: true });
  });

  it("posts the reply under the comment's thread", async () => {
    const onCommentPosted = vi.fn();
    const shared = memoryStorage();
    await newBot({ storage: shared, onCommentPosted }).handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);

    await newBot({ storage: shared, onCommentPosted }).handleUpdate(messageUpdate(2, 6, 'Same thing happened to me.') as never);

    expect(prismaMock.comment.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: COMMENT, confessionId: CONFESSION, ...VISIBLE },
    }));
    expect(prismaMock.comment.create).toHaveBeenCalledWith({
      data: {
        confessionId: CONFESSION,
        authorId: 'user-1',
        content: 'Same thing happened to me.',
        parentId: ROOT,
        replyToId: COMMENT,
        asConfessor: false,
      },
      select: { id: true },
    });
    expect(onCommentPosted).toHaveBeenCalledWith('new-reply');
    const posted = sent().at(-1)!;
    expect(posted.payload.text).toBe('✅ Your reply on confession #0007 has been posted.');
    expect(posted.payload.reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://app.example/?post=7&comment=new-reply');
    // The notices decide who hears about it; the bot does not message the confessor itself.
    expect(sent().some((call) => call.payload.chat_id === '5555')).toBe(false);
  });

  it('threads a reply to a top-level comment under that comment', async () => {
    prismaMock.comment.findFirst.mockResolvedValue({ id: ROOT, parentId: null, confessionId: CONFESSION, confession: { confessionNumber: 7 } });
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, `rc:${ROOT}`) as never);

    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'Thank you.') as never);

    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ parentId: ROOT, replyToId: ROOT }),
    }));
  });

  it('posts as Author when the confessor replies', async () => {
    prismaMock.confession.findUnique.mockResolvedValue(confessionBy('user-1'));
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);

    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'Thank you all.') as never);

    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ asConfessor: true, replyToId: COMMENT }),
    }));
  });

  it('refuses a reply to a removed comment', async () => {
    // Removed before the tap.
    prismaMock.comment.findFirst.mockResolvedValueOnce(null);
    await newBot().handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);
    const answer = calls.filter((call) => call.method === 'answerCallbackQuery').at(-1)!;
    expect(answer.payload).toMatchObject({ text: 'This confession is no longer available for replies.', show_alert: true });
    expect(sent()).toHaveLength(0);

    // Removed between the tap and the reply.
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(2, 5, `rc:${COMMENT}`) as never);
    prismaMock.comment.findFirst.mockResolvedValueOnce(null);
    await newBot({ storage: shared }).handleUpdate(messageUpdate(3, 6, 'Too late?') as never);

    expect(sent().at(-1)!.payload.text).toBe('This confession is no longer available for replies.');
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
  });

  it('ignores button data that is not a comment id', async () => {
    await newBot().handleUpdate(callbackUpdate(1, 5, 'rc:not-an-id') as never);

    expect(prismaMock.comment.findFirst).not.toHaveBeenCalled();
  });
});

describe('a top-level comment from Telegram', () => {
  async function commentOnConfession(options?: BotOptions) {
    const shared = memoryStorage();
    await newBot({ ...options, storage: shared }).handleUpdate(callbackUpdate(1, 5, `reply:${CONFESSION}`) as never);
    await newBot({ ...options, storage: shared }).handleUpdate(messageUpdate(2, 6, 'Thanks for sharing this.') as never);
  }

  it('hands a top-level comment to onCommentPosted', async () => {
    const onCommentPosted = vi.fn();

    await commentOnConfession({ onCommentPosted });

    expect(prismaMock.comment.create).toHaveBeenCalledWith({
      data: {
        confessionId: CONFESSION,
        authorId: 'user-1',
        content: 'Thanks for sharing this.',
        parentId: null,
        replyToId: null,
        asConfessor: false,
      },
      select: { id: true },
    });
    expect(onCommentPosted).toHaveBeenCalledWith('new-reply');
    expect(sent().some((call) => call.payload.chat_id === '5555')).toBe(false);
  });

  it('still tells the confessor directly when nothing else will', async () => {
    await commentOnConfession();

    expect(sent().some((call) => call.payload.chat_id === '5555')).toBe(true);
  });

  it("posts the confessor's own comment as Author", async () => {
    prismaMock.confession.findUnique.mockResolvedValue(confessionBy('user-1'));

    await commentOnConfession();

    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ asConfessor: true, parentId: null }),
    }));
    expect(sent().some((call) => call.payload.chat_id === '5555')).toBe(false);
  });
});

describe('reply limits', () => {
  it('refuses a reply over 2,000 characters and keeps the reply open', async () => {
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);
    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'x'.repeat(2001)) as never);

    expect(prismaMock.comment.create).not.toHaveBeenCalled();
    const refusal = sent().at(-1)!;
    expect(refusal.payload.text).toBe('Comments can be at most 2,000 characters. Shorten it and send it again, or send /cancel to stop.');
    expect(refusal.payload.reply_markup).toMatchObject({ force_reply: true });

    await newBot({ storage: shared }).handleUpdate(messageUpdate(3, 7, 'Shorter now.') as never);
    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ content: 'Shorter now.', replyToId: COMMENT }),
    }));
  });

  it('accepts a reply of exactly 2,000 characters', async () => {
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);
    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'x'.repeat(2000)) as never);
    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ content: 'x'.repeat(2000) }),
    }));
  });

  it('refuses a 16th comment within a minute and keeps the reply open', async () => {
    prismaMock.comment.count.mockResolvedValueOnce(15);
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);
    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'One more.') as never);

    expect(prismaMock.comment.count).toHaveBeenCalledWith({
      where: { authorId: 'user-1', createdAt: { gte: expect.any(Date) } },
    });
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
    const refusal = sent().at(-1)!;
    expect(refusal.payload.text).toBe("You're commenting very fast. Wait a moment, then send it again.");
    expect(refusal.payload.reply_markup).toMatchObject({ force_reply: true });

    await newBot({ storage: shared }).handleUpdate(messageUpdate(3, 7, 'One more.') as never);
    expect(prismaMock.comment.create).toHaveBeenCalledTimes(1);
  });
});

describe('comment media moderation button (cmrm)', () => {
  it('denies non-staff users from removing comment media', async () => {
    const onRemoveCommentMedia = vi.fn(async () => 'removed' as const);
    await newBot({ onRemoveCommentMedia }).handleUpdate(callbackUpdate(10, 50, `cmrm:${COMMENT}`) as never);

    expect(onRemoveCommentMedia).not.toHaveBeenCalled();
    const answers = calls.filter((c) => c.method === 'answerCallbackQuery');
    expect(answers.at(-1)?.payload).toMatchObject({ text: 'Staff only.', show_alert: true });
  });

  it('allows staff users to remove comment media and updates the button', async () => {
    vi.stubEnv('ADMIN_TELEGRAM_IDS', String(USER.id));
    const onRemoveCommentMedia = vi.fn(async () => 'removed' as const);
    await newBot({ onRemoveCommentMedia }).handleUpdate(callbackUpdate(11, 51, `cmrm:${COMMENT}`) as never);

    expect(onRemoveCommentMedia).toHaveBeenCalledWith(COMMENT, USER.id);
    const answers = calls.filter((c) => c.method === 'answerCallbackQuery');
    expect(answers.at(-1)?.payload).toMatchObject({ text: 'Removed.' });
    const edits = calls.filter((c) => c.method === 'editMessageReplyMarkup');
    expect(edits.at(-1)?.payload.reply_markup).toMatchObject({
      inline_keyboard: [[{ text: '🗑 Removed', callback_data: 'cmrm:done' }]],
    });
  });
});
