import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  comment: { findUnique: vi.fn(), count: vi.fn() },
}));
const notifyMock = vi.hoisted(() => ({
  notifyComment: vi.fn(async () => true),
  notifyCommentReply: vi.fn(async () => true),
}));

vi.mock('@dbu/database', () => ({ prisma: prismaMock }));
vi.mock('../apps/api/src/notify.js', () => notifyMock);

import { notifyCommentActivity } from '../apps/api/src/commentNotices';

const CREATED = new Date('2026-12-06T10:00:00Z');
const confessor = { id: 'u-7001', telegramId: 7001n, language: 'en' };
const commenter = { id: 'u-2001', telegramId: 2001n, language: 'en' };
const answered = { id: 'u-3002', telegramId: 3002n, language: 'am' };

function comment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r-1',
    content: 'Same thing happened to me.',
    createdAt: CREATED,
    replyToId: null,
    author: commenter,
    replyTo: null,
    confession: { confessionNumber: 24, author: confessor },
    ...overrides,
  };
}

function replyTo(author: typeof answered) {
  return { replyToId: 'c-1', replyTo: { id: 'c-1', author } };
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.comment.count.mockResolvedValue(0);
});

describe('who hears about a comment', () => {
  it('tells the writer of the comment answered', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(comment(replyTo(answered)));

    await notifyCommentActivity('r-1');

    expect(prismaMock.comment.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'r-1' } }));
    expect(notifyMock.notifyCommentReply).toHaveBeenCalledWith({
      telegramId: 3002n,
      language: 'am',
      number: 24,
      body: 'Same thing happened to me.',
      replyId: 'r-1',
    });
    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
  });

  it('tells the confessor about a new top-level comment', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(comment());

    await notifyCommentActivity('r-1');

    expect(notifyMock.notifyComment).toHaveBeenCalledWith({
      telegramId: 7001n,
      language: 'en',
      number: 24,
      body: 'Same thing happened to me.',
    });
    expect(notifyMock.notifyCommentReply).not.toHaveBeenCalled();
  });

  it('does not tell the confessor about replies between others', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(comment(replyTo(answered)));

    await notifyCommentActivity('r-1');

    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
    expect(notifyMock.notifyCommentReply).not.toHaveBeenCalledWith(expect.objectContaining({ telegramId: 7001n }));
  });

  it('tells the confessor once when someone answers their own comment', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(comment(replyTo(confessor)));

    await notifyCommentActivity('r-1');

    expect(notifyMock.notifyCommentReply).toHaveBeenCalledTimes(1);
    expect(notifyMock.notifyCommentReply).toHaveBeenCalledWith(expect.objectContaining({ telegramId: 7001n }));
    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
  });

  it('does not message about browser comments', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(comment({
      author: { id: 'u-web', telegramId: -5n, language: 'en' },
      ...replyTo(answered),
    }));
    await notifyCommentActivity('r-1');
    prismaMock.comment.findUnique.mockResolvedValue(comment({ author: { id: 'u-web', telegramId: -5n, language: 'en' } }));
    await notifyCommentActivity('r-1');

    expect(notifyMock.notifyCommentReply).not.toHaveBeenCalled();
    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
  });

  it('does not message someone about their own reply', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(comment({ author: answered, ...replyTo(answered) }));

    await notifyCommentActivity('r-1');

    expect(notifyMock.notifyCommentReply).not.toHaveBeenCalled();
    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
  });

  it('does not tell the confessor about their own comment', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(comment({ author: confessor }));

    await notifyCommentActivity('r-1');

    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
  });

  it('does not message a browser account', async () => {
    const browserWriter = { id: 'u-web', telegramId: -9n, language: 'en' };
    prismaMock.comment.findUnique.mockResolvedValue(comment(replyTo(browserWriter)));
    await notifyCommentActivity('r-1');
    prismaMock.comment.findUnique.mockResolvedValue(comment({ confession: { confessionNumber: 24, author: browserWriter } }));
    await notifyCommentActivity('r-1');

    expect(notifyMock.notifyCommentReply).not.toHaveBeenCalled();
    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
  });

  it('holds a second reply notice for 10 minutes', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(comment(replyTo(answered)));
    prismaMock.comment.count.mockResolvedValue(1);

    await notifyCommentActivity('r-1');

    expect(prismaMock.comment.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        replyToId: 'c-1',
        authorId: { not: 'u-3002' },
        createdAt: { gte: new Date(CREATED.getTime() - 10 * 60_000), lt: CREATED },
      }),
    });
    expect(notifyMock.notifyCommentReply).not.toHaveBeenCalled();
  });

  it('does nothing for a comment that is gone', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(null);

    await notifyCommentActivity('r-1');

    expect(notifyMock.notifyCommentReply).not.toHaveBeenCalled();
    expect(notifyMock.notifyComment).not.toHaveBeenCalled();
  });
});
