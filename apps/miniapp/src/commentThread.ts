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
      (b.comment.likes ?? 0) - (a.comment.likes ?? 0)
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
