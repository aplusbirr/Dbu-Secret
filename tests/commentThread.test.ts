import { describe, expect, it } from 'vitest';
import type { CommentItem } from '../apps/miniapp/src/data';
import {
  REPLIES_SHOWN,
  buildThreads,
  displayCommentVotes,
  displayLikes,
  foldReplies,
  growWindow,
  mergeArrivals,
  orderThreads,
  rankThreads,
  revealThread,
  threadOf,
  usesDeviceComments,
} from '../apps/miniapp/src/commentThread';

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
    expect(displayCommentVotes(comment('x', { likes: 4, dislikes: 2, disliked: true }), 'live', false, false)).toEqual({
      likes: 4,
      dislikes: 2,
      liked: false,
      disliked: true,
    });
    expect(displayCommentVotes(comment('x', { likes: 1, dislikes: 1 }), 'local', false, true)).toEqual({
      likes: 1,
      dislikes: 2,
      liked: false,
      disliked: true,
    });
  });
});

describe('live arrivals', () => {
  it('ranks comments that came after the ranking first under most relevant', () => {
    const ranked = [comment('a', { likes: 9 }), comment('b', { likes: 1 })];
    const rank = rankThreads(ranked, (item) => item.likes ?? 0);
    const threads = orderThreads([...ranked, comment('new')], 'relevant', rank);
    expect(threads.map((thread) => thread.comment.id)).toEqual(['new', 'a', 'b']);
  });

  it('keeps the order it ranked while likes change, and shows the real count', () => {
    const rank = rankThreads([comment('a', { likes: 0 }), comment('b', { likes: 1 })], (item) => item.likes ?? 0);
    const threads = orderThreads([comment('a', { likes: 50 }), comment('b', { likes: 1 })], 'relevant', rank);
    expect(threads.map((thread) => thread.comment.id)).toEqual(['b', 'a']);
    expect(threads[1].comment.likes).toBe(50);
  });

  it('keeps the order it ranked when replies arrive', () => {
    const list = [comment('a'), comment('b'), comment('c')];
    // Equal likes and replies: newest first.
    const rank = rankThreads(list, () => 0);
    const later = [...list, comment('r1', { parentId: 'a' }), comment('r2', { parentId: 'a' })];
    expect(orderThreads(later, 'relevant', rank).map((thread) => thread.comment.id)).toEqual(['c', 'b', 'a']);
  });

  it('puts several new comments first, newest first', () => {
    const rank = rankThreads([comment('a')], () => 0);
    const threads = orderThreads([comment('a'), comment('n1'), comment('n2')], 'relevant', rank);
    expect(threads.map((thread) => thread.comment.id)).toEqual(['n2', 'n1', 'a']);
  });

  it('appends new comments and reports them', () => {
    const merged = mergeArrivals([comment('a'), comment('b')], [comment('b'), comment('c'), comment('r', { parentId: 'a' })]);
    expect(merged.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'r']);
    expect(merged.added.map((item) => item.id)).toEqual(['c', 'r']);
  });

  it('skips comments removed on this device, and replies under them', () => {
    const incoming = [comment('gone'), comment('r', { parentId: 'gone' }), comment('c')];
    const merged = mergeArrivals([comment('a')], incoming, new Set(['gone']));
    expect(merged.added.map((item) => item.id)).toEqual(['c']);
  });

  it('ignores a comment the list already has', () => {
    const list = [comment('a'), comment('mine-1', { mine: true })];
    const merged = mergeArrivals(list, [comment('mine-1', { mine: true })]);
    expect(merged.items).toBe(list);
    expect(merged.added).toEqual([]);
  });

  const thirty = Array.from({ length: 30 }, (_, i) => `t${i}`);

  it('keeps every thread on screen when new ones sort above them', () => {
    expect(growWindow(20, thirty, ['n1', 'n2', ...thirty])).toBe(22);
  });

  it('does not grow for new threads that sort behind the window', () => {
    expect(growWindow(20, thirty, [...thirty, 'n1'])).toBe(20);
  });

  it('shows a new thread when nothing was hidden', () => {
    const twenty = thirty.slice(0, 20);
    expect(growWindow(20, twenty, [...twenty, 'n1'])).toBe(21);
  });

  it('reveals a thread past the window', () => {
    const forty = Array.from({ length: 40 }, (_, i) => `t${i}`);
    expect(revealThread(20, forty, 't34')).toBe(35);
    expect(revealThread(20, forty, 't3')).toBe(20);
    expect(revealThread(20, forty, 'gone')).toBe(20);
  });
});

describe('comments kept on this device', () => {
  it('belong only to demo posts; a real post reads its comments from the server', () => {
    expect(usesDeviceComments('demo-3')).toBe(true);
    expect(usesDeviceComments('8ac52759-42c4-4f30-9941-21e803094346')).toBe(false);
    expect(usesDeviceComments('local-1733500000000')).toBe(false);
  });
});
