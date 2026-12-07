import { prisma } from '@dbu/database';
import { isBotOwnerTelegramId } from './botAdmins.js';
import { mediaForStaff } from './media.js';
import { reactionsReceived } from './reactionStats.js';

/** How many confessions one account sent, by outcome. */
export interface PostTally {
  total: number;
  published: number;
  rejected: number;
  removed: number;
  waiting: number;
}

/** Who a Telegram account is. Only sent to admins, never to moderators. */
export interface AuthorIdentity {
  /** The user id the staff user routes take, so an admin can message them. */
  userId: string;
  username: string | null;
  name: string | null;
  telegramId: string;
  /** Reactions their published confessions have received. */
  reactions: number;
}

/** What moderators may know about whoever sent a confession. It never identifies them; admins also get `identity`. */
export interface AuthorSummary {
  source: 'telegram' | 'web';
  joinedAt: string;
  banned: boolean;
  /** Every confession from this author, including the one being reviewed. */
  posts: PostTally;
  identity?: AuthorIdentity;
}

interface QueueRow {
  id: string;
  authorId: string | null;
  _count: { reports: number };
}

export function emptyTally(): PostTally {
  return { total: 0, published: 0, rejected: 0, removed: 0, waiting: 0 };
}

/** Confession counts by outcome for each of the given accounts. */
export async function postTallies(authorIds: string[]): Promise<Map<string, PostTally>> {
  const tallies = new Map<string, PostTally>();
  if (authorIds.length === 0) return tallies;
  const groups = await prisma.confession.groupBy({
    by: ['authorId', 'status'],
    where: { authorId: { in: authorIds } },
    _count: { _all: true },
  });
  for (const group of groups) {
    if (!group.authorId) continue;
    const posts = tallies.get(group.authorId) ?? emptyTally();
    tallies.set(group.authorId, posts);
    const count = group._count._all;
    posts.total += count;
    if (group.status === 'published' || group.status === 'approved') posts.published += count;
    else if (group.status === 'rejected') posts.rejected += count;
    else if (group.status === 'removed') posts.removed += count;
    else posts.waiting += count;
  }
  return tallies;
}

async function authorSummaries(authorIds: string[], identify: boolean): Promise<Map<string, AuthorSummary>> {
  const summaries = new Map<string, AuthorSummary>();
  if (authorIds.length === 0) return summaries;
  const [users, tallies, reactions] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: authorIds } },
      select: {
        id: true,
        telegramId: true,
        isBanned: true,
        createdAt: true,
        telegramUsername: true,
        telegramFirstName: true,
        telegramLastName: true,
      },
    }),
    postTallies(authorIds),
    identify ? reactionsReceived(authorIds) : Promise.resolve(new Map()),
  ]);
  for (const user of users) {
    const telegram = user.telegramId > 0n;
    const hiddenOwner = isBotOwnerTelegramId(user.telegramId);
    summaries.set(user.id, {
      source: telegram ? 'telegram' : 'web',
      joinedAt: user.createdAt.toISOString(),
      banned: user.isBanned,
      posts: tallies.get(user.id) ?? emptyTally(),
      // Web visitors have nothing to identify them by, and bot owners remain hidden from staff queues.
      ...(identify && telegram && !hiddenOwner
        ? {
            identity: {
              userId: user.id,
              username: user.telegramUsername,
              name: [user.telegramFirstName, user.telegramLastName].filter(Boolean).join(' ') || null,
              telegramId: String(user.telegramId),
              reactions: reactions.get(user.id)?.total ?? 0,
            },
          }
        : {}),
    });
  }
  return summaries;
}

/**
 * Everything a moderator needs to judge a waiting confession: the attachment
 * with a direct link, the open report count, and the author's track record.
 * The raw author id is left out, so moderators cannot link posts to one person.
 * Admins pass `identify` to also see which Telegram account sent each post.
 */
export async function describeQueue<T extends QueueRow>(items: T[], identify = false) {
  const authorIds = [...new Set(items.map((item) => item.authorId).filter((id): id is string => Boolean(id)))];
  const authors = await authorSummaries(authorIds, identify);
  return Promise.all(
    items.map(async ({ authorId, ...item }) => ({
      ...item,
      openReports: item._count.reports,
      media: await mediaForStaff(item.id),
      author: authorId ? authors.get(authorId) ?? null : null,
    })),
  );
}
