import { describe, expect, it } from 'vitest';
import type { CommentItem } from '../apps/miniapp/src/data';
import { REPLIES_SHOWN, buildThreads, displayLikes, foldReplies, threadOf } from '../apps/miniapp/src/commentThread';

function comment(id: string, extra: Partial<CommentItem> = {}): CommentItem {
  // createdAt is display text ("2h", "just now"), so order comes from list position.
  return { id, content: `Comment ${id}`, createdAt: 'just now', ...extra };
}

// In list order, oldest first, as the server sends them.
const items: CommentItem[] = [
  comment('a', { likes: 1 }),
  comment('b', { likes: 5 }),
  comment('r1', { parentId: 'a', replyToId: 'a' }),
  comment('c', { likes: 1 }),
  comment('r2', { parentId: 'a', replyToId: 'r1' }),
  comment('r3', { parentId: 'c', replyToId: 'c' }),
  comment('orphan', { parentId: 'gone', replyToId: 'gone' }),
];

const ids = (threads: ReturnType<typeof buildThreads>) => threads.map((thread) => thread.comment.id);

describe('comment threads', () => {
  it('puts replies under their top comment, oldest first', () => {
    const threads = buildThreads(items, 'oldest');

    expect(threads.find((thread) => thread.comment.id === 'a')?.replies.map((reply) => reply.id)).toEqual(['r1', 'r2']);
    expect(threads.find((thread) => thread.comment.id === 'c')?.replies.map((reply) => reply.id)).toEqual(['r3']);
  });

  it('drops replies whose top comment is missing', () => {
    const threads = buildThreads(items, 'oldest');

    expect(threads.flatMap((thread) => [thread.comment.id, ...thread.replies.map((reply) => reply.id)])).not.toContain('orphan');
  });

  it('keeps list order for oldest and reverses it for newest', () => {
    expect(ids(buildThreads(items, 'oldest'))).toEqual(['a', 'b', 'c']);
    expect(ids(buildThreads(items, 'newest'))).toEqual(['c', 'b', 'a']);
    // Replies always run oldest first.
    expect(buildThreads(items, 'newest').find((thread) => thread.comment.id === 'a')?.replies.map((reply) => reply.id))
      .toEqual(['r1', 'r2']);
  });

  it('sorts most relevant by likes, then replies, then newest', () => {
    const more = [...items, comment('d'), comment('e')];

    // b has the most likes; a and c tie on likes, a has more replies; d and e tie on both, e is newer.
    expect(ids(buildThreads(more, 'relevant'))).toEqual(['b', 'a', 'c', 'e', 'd']);
  });

  it('folds replies after the first two', () => {
    const replies = ['1', '2', '3', '4', '5'].map((id) => comment(id, { parentId: 'a' }));

    expect(REPLIES_SHOWN).toBe(2);
    expect(foldReplies(replies, false)).toEqual({ shown: replies.slice(0, 2), hidden: 3 });
    expect(foldReplies(replies, true)).toEqual({ shown: replies, hidden: 0 });
    expect(foldReplies(replies.slice(0, 2), false)).toEqual({ shown: replies.slice(0, 2), hidden: 0 });
  });

  it("finds a comment's thread", () => {
    expect(threadOf(items, 'r2')).toBe('a');
    expect(threadOf(items, 'b')).toBe('b');
    expect(threadOf(items, 'unknown')).toBeNull();
  });

  it("uses the server's likes in the live app", () => {
    expect(displayLikes(comment('x', { likes: 4, liked: true }), 'live', true)).toEqual({ likes: 4, liked: true });
    expect(displayLikes(comment('x', { likes: 4 }), 'live', true)).toEqual({ likes: 4, liked: false });
    expect(displayLikes(comment('x', { likes: 0 }), 'local', true)).toEqual({ likes: 1, liked: true });
    expect(displayLikes(comment('x'), 'local', false)).toEqual({ likes: 0, liked: false });
  });
});
