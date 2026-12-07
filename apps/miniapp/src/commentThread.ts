import type { CommentItem } from './data';

/** How the comment sheet orders its top-level comments. Replies always run oldest first. */
export type ThreadSort = 'relevant' | 'newest' | 'oldest';

/** A top-level comment with the replies in its thread (one level deep, as on Facebook). */
export interface CommentThread {
  comment: CommentItem;
  replies: CommentItem[];
}

/** Replies shown under a comment before the rest fold into "View N more replies". */
export const REPLIES_SHOWN = 2;

/** Top-level comments shown at first; the rest wait behind "View more comments". */
export const THREADS_SHOWN = 20;

/**
 * Groups comments into threads and orders them. Comments arrive oldest first, and the times they carry
 * are display text ("2h", "just now"), so list position is the order. A reply whose top-level comment
 * isn't in the list (removed) is left out, as the server does.
 */
export function buildThreads(items: CommentItem[], sort: ThreadSort): CommentThread[] {
  const threads = items
    .filter((item) => !item.parentId)
    .map((comment, position) => ({ comment, position, replies: [] as CommentItem[] }));
  const byId = new Map(threads.map((thread) => [thread.comment.id, thread]));
  for (const item of items) {
    if (item.parentId) byId.get(item.parentId)?.replies.push(item);
  }

  const ordered = [...threads];
  if (sort === 'newest') {
    ordered.reverse();
  } else if (sort === 'relevant') {
    ordered.sort((a, b) =>
      ((b.comment.likes ?? 0) - (b.comment.dislikes ?? 0)) - ((a.comment.likes ?? 0) - (a.comment.dislikes ?? 0))
      || b.replies.length - a.replies.length
      || b.position - a.position);
  }
  return ordered.map(({ comment, replies }) => ({ comment, replies }));
}

/** The replies to show under a comment: the first two, unless the thread is open. */
export function foldReplies(replies: CommentItem[], expanded: boolean): { shown: CommentItem[]; hidden: number } {
  if (expanded || replies.length <= REPLIES_SHOWN) return { shown: replies, hidden: 0 };
  return { shown: replies.slice(0, REPLIES_SHOWN), hidden: replies.length - REPLIES_SHOWN };
}

/** The id of the top-level comment whose thread holds `commentId`, or null when it isn't in the list. */
export function threadOf(items: CommentItem[], commentId: string): string | null {
  const item = items.find((candidate) => candidate.id === commentId);
  if (!item) return null;
  return item.parentId ?? item.id;
}

/**
 * The like count and state to show. In the live app they come from the server, for everyone; demo and
 * device-only comments count this device's like on top.
 */
export function displayLikes(
  item: CommentItem,
  source: 'live' | 'local',
  locallyLiked: boolean,
): { likes: number; liked: boolean } {
  if (source === 'live') return { likes: item.likes ?? 0, liked: item.liked === true };
  return { likes: (item.likes ?? 0) + (locallyLiked ? 1 : 0), liked: locallyLiked };
}

/**
 * The like and dislike counts and states to show. In the live app they come from the server;
 * demo and device-only comments add this device's local vote on top.
 */
export function displayCommentVotes(
  item: CommentItem,
  source: 'live' | 'local',
  locallyLiked: boolean,
  locallyDisliked: boolean,
): { likes: number; dislikes: number; liked: boolean; disliked: boolean } {
  if (source === 'live') {
    return {
      likes: item.likes ?? 0,
      dislikes: item.dislikes ?? 0,
      liked: item.liked === true,
      disliked: item.disliked === true,
    };
  }
  return {
    likes: (item.likes ?? 0) + (locallyLiked ? 1 : 0),
    dislikes: (item.dislikes ?? 0) + (locallyDisliked ? 1 : 0),
    liked: locallyLiked,
    disliked: locallyDisliked && !locallyLiked,
  };
}

/**
 * The "Most relevant" order as it stands now (likes, then replies, then newest), as each top-level comment's place in
 * it. orderThreads keeps that order until the next ranking, so threads hold still while people like and reply.
 */
export function rankThreads(items: CommentItem[], likesOf: (item: CommentItem) => number): Record<string, number> {
  const ranked = buildThreads(items.map((item) => ({ ...item, likes: likesOf(item) })), 'relevant');
  return Object.fromEntries(ranked.map((thread, place) => [thread.comment.id, place]));
}

/**
 * Threads in the order the sheet shows them. "Newest" and "Oldest" follow the list. "Most relevant" keeps the places in
 * `rank` (from rankThreads, taken when the list loaded or the sort changed); a top-level comment missing from it (the
 * viewer's own, or one that arrived live) goes first, newest first, where it is seen.
 */
export function orderThreads(items: CommentItem[], sort: ThreadSort, rank: Record<string, number>): CommentThread[] {
  if (sort !== 'relevant') return buildThreads(items, sort);
  const threads = buildThreads(items, 'oldest').map((thread, position) => ({
    thread,
    position,
    place: rank[thread.comment.id] as number | undefined,
  }));
  threads.sort((a, b) => {
    if (a.place === undefined || b.place === undefined) {
      if (a.place === b.place) return b.position - a.position;
      return a.place === undefined ? -1 : 1;
    }
    return a.place - b.place;
  });
  return threads.map(({ thread }) => thread);
}

/**
 * `items` plus the comments of `incoming` it doesn't have yet, appended in their order, and which ones those were.
 * When nothing is new it returns `items` itself, so a caller can tell nothing changed. Comments in `removed` (deleted
 * on this device) and replies under them are skipped, so a check already on its way can't bring them back.
 */
export function mergeArrivals(
  items: CommentItem[],
  incoming: CommentItem[],
  removed: ReadonlySet<string> = new Set(),
): { items: CommentItem[]; added: CommentItem[] } {
  const known = new Set(items.map((item) => item.id));
  const added: CommentItem[] = [];
  for (const item of incoming) {
    if (known.has(item.id) || removed.has(item.id) || (item.parentId && removed.has(item.parentId))) continue;
    known.add(item.id);
    added.push(item);
  }
  return { items: added.length > 0 ? [...items, ...added] : items, added };
}

/**
 * How many threads to show after the order changed from `before` to `after` (thread ids in display order), so that
 * no thread that was on screen moves behind "View more comments". When nothing was hidden, nothing becomes hidden.
 */
export function growWindow(shown: number, before: string[], after: string[]): number {
  if (before.length <= shown) return Math.max(shown, after.length);
  const onScreen = new Set(before.slice(0, shown));
  let last = -1;
  after.forEach((id, index) => {
    if (onScreen.has(id)) last = index;
  });
  return Math.max(shown, last + 1);
}

/** The window size that includes `threadId`; unchanged when it is already shown or isn't in `order`. */
export function revealThread(shown: number, order: string[], threadId: string): number {
  return Math.max(shown, order.indexOf(threadId) + 1);
}

/**
 * Whether a post's comments live on this device. Only demo posts keep them here; a real post's comments come from
 * the server, and anything this device saved for it is left over from before comments went online.
 */
export function usesDeviceComments(confessionId: string): boolean {
  return confessionId.startsWith('demo-');
}
