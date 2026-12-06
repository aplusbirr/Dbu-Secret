import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Telegram } from 'telegraf';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    upsert: vi.fn(),
  },
  category: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  confession: {
    create: vi.fn(),
    findUnique: vi.fn(),
  },
  createPublishedConfession: vi.fn(),
  comment: {
    create: vi.fn(),
    count: vi.fn(),
  },
}));
vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: prismaMock.createPublishedConfession,
  createPendingConfession: vi.fn(),
  // These tests follow a confession going live, which happens while Auto-post is on.
  readAutoPublish: async () => true,
}));

import { createBot, notifyPollingSubscribers } from '../apps/bot/src/index';

const USER = { id: 7001, is_bot: false, first_name: 'Student' };
const BOT = { id: 9001, is_bot: true, first_name: 'DBU Secret' };
const CHAT = { id: 7001, type: 'private' as const, first_name: 'Student' };
const CATEGORY = { id: 'category-1', slug: 'campus-life', nameEn: 'Campus life', nameAm: 'የካምፓስ ሕይወት' };

function messageUpdate(updateId: number, messageId: number, text: string) {
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
      date: 1,
      chat: CHAT,
      from: USER,
      text,
    },
  };
}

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
        text: 'Choose an action',
        ...(replyToText ? { reply_to_message: { text: replyToText } } : {}),
      },
      data,
    },
  };
}

describe('Telegram bot confession submission', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Telegram.prototype, 'callApi').mockImplementation(async () => ({}) as never);
    vi.stubEnv('ADMIN_TELEGRAM_IDS', '');
    vi.stubEnv('VITE_ADMIN_IDS', '');
    prismaMock.user.findUnique.mockResolvedValue({ language: 'en' });
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.user.upsert.mockResolvedValue({ id: 'user-1', isBanned: false });
    prismaMock.category.findMany.mockResolvedValue([CATEGORY]);
    prismaMock.category.findUnique.mockResolvedValue(CATEGORY);
    prismaMock.createPublishedConfession.mockResolvedValue({
      confession: { id: 'confession-123456' },
      number: 7,
    });
    prismaMock.confession.findUnique.mockResolvedValue({
      id: 'confession-123456',
      status: 'published',
      confessionNumber: 7,
      author: null,
    });
    prismaMock.comment.create.mockResolvedValue({ id: 'comment-1' });
    prismaMock.comment.count.mockResolvedValue(0);
  });

  it('waits for explicit confirmation after the user selects a category', async () => {
    const bot = createBot('123456:TEST_token');
    bot.botInfo = { id: BOT.id, is_bot: true, first_name: BOT.first_name, username: 'test_bot' };

    await bot.handleUpdate(messageUpdate(1, 1, '/submit') as never);
    await bot.handleUpdate(messageUpdate(2, 2, 'A complete confession for the review queue.') as never);
    await bot.handleUpdate(callbackUpdate(3, 3, 'cat:campus-life', 'A complete confession for the review queue.') as never);

    expect(prismaMock.createPublishedConfession).not.toHaveBeenCalled();

    await bot.handleUpdate(callbackUpdate(4, 3, 'confession:confirm') as never);

    expect(prismaMock.category.findUnique).toHaveBeenCalled();
    expect(prismaMock.user.upsert).toHaveBeenCalled();
    expect(prismaMock.createPublishedConfession).toHaveBeenCalledWith({
      content: 'A complete confession for the review queue.',
      language: 'en',
      authorId: 'user-1',
      categoryId: CATEGORY.id,
    });
  });

  it('does not save a confession when the user cancels the review step', async () => {
    const bot = createBot('123456:TEST_token');
    bot.botInfo = { id: BOT.id, is_bot: true, first_name: BOT.first_name, username: 'test_bot' };

    await bot.handleUpdate(messageUpdate(10, 10, '/submit') as never);
    await bot.handleUpdate(messageUpdate(11, 11, 'A complete confession for the review queue.') as never);
    await bot.handleUpdate(callbackUpdate(12, 12, 'cat:skip', 'A complete confession for the review queue.') as never);
    await bot.handleUpdate(callbackUpdate(13, 12, 'confession:cancel') as never);

    expect(prismaMock.createPublishedConfession).not.toHaveBeenCalled();
  });

  it('creates an anonymous comment after the user replies to a published confession', async () => {
    const bot = createBot('123456:TEST_token');
    bot.botInfo = { id: BOT.id, is_bot: true, first_name: BOT.first_name, username: 'test_bot' };

    prismaMock.comment.create.mockResolvedValue({ id: 'comment-1' });

    await bot.handleUpdate(callbackUpdate(20, 20, 'reply:confession-123456') as never);
    await bot.handleUpdate(messageUpdate(21, 21, 'Thanks for sharing this.') as never);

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

  it('does not create a comment if the confession is no longer published', async () => {
    const bot = createBot('123456:TEST_token');
    bot.botInfo = { id: BOT.id, is_bot: true, first_name: BOT.first_name, username: 'test_bot' };
    prismaMock.confession.findUnique
      .mockResolvedValueOnce({
        id: 'confession-123456',
        status: 'published',
        confessionNumber: 7,
      })
      .mockResolvedValueOnce({
        id: 'confession-123456',
        status: 'removed',
        confessionNumber: 7,
        author: null,
      });

    await bot.handleUpdate(callbackUpdate(30, 30, 'reply:confession-123456') as never);
    await bot.handleUpdate(messageUpdate(31, 31, 'Thanks for sharing this.') as never);

    expect(prismaMock.comment.create).not.toHaveBeenCalled();
  });

  it('notifies opted-in subscribers except the author in the polling bot', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { telegramId: 7001n, language: 'en' },
      { telegramId: 7002n, language: 'am' },
    ]);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await notifyPollingSubscribers('123456:TEST_token', {
      confessionId: 'confession-123456',
      number: 7,
      content: 'A new published confession.',
      categoryEn: 'Campus life',
      categoryAm: 'የካምፓስ ሕይወት',
      authorTelegramId: 7001n,
    });
    vi.unstubAllGlobals();

    expect(prismaMock.user.findMany).toHaveBeenCalledWith({
      where: { telegramId: { gt: 0n }, notifyNewConfessions: true },
      select: { telegramId: true, language: true },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = fetchMock.mock.calls[0]!;
    expect(request[0]).toBe('https://api.telegram.org/bot123456:TEST_token/sendMessage');
    expect(JSON.parse(request[1].body)).toMatchObject({
      chat_id: '7002',
      text: expect.stringContaining('#0007'),
    });
  });
});
