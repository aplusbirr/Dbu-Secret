import { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { createPendingConfession, createPublishedConfession, prisma, Prisma, readAutoPublish } from '@dbu/database';
import { commentEditSchema, commentListQuerySchema, commentSchema, editConfessionSchema, reactionSchema, reportSchema, submitConfessionSchema, type ReactionKind } from '@dbu/validation';
import { COMMENT_FLOOD_LIMIT } from '@dbu/types';
import { telegramProfileData } from '../telegramAuth.js';
import { readCommunityStatsRecord } from '../communityStats.js';
import { readHomeHero } from '../homeHero.js';
import { identityFrom } from '../requestIdentity.js';
import { env } from '../env.js';
import { botStaffAccessFor } from '../botAdmins.js';
import { randomUUID } from 'node:crypto';
import {
  MediaError,
  claimUpload,
  createUploadSlot,
  decodeMedia,
  mediaInfo,
  removeMedia,
  saveMedia,
  sendMedia,
  uploadRequestProblem,
  verifyUploadToken,
  type MediaMime,
} from '../media.js';
import {
  CommentMediaError,
  decodeCommentMedia,
  removeCommentMedia,
  saveCommentMedia,
  sendCommentMedia,
} from '../commentMedia.js';
import {
  alertAdminsCommentMedia,
} from '../adminAlerts.js';
import {
  notifyAdminsNewReport,
  notifyAdminsNewSubmission,
  notifyCommentPosted,
  notifyNewConfessionToUsers,
  notifyPublished,
  notifyReceived,
} from '../notify.js';
import { inBackground } from '../background.js';
import { notifyCommentActivity } from '../commentNotices.js';
import { activeAdmin } from '../staffAuth.js';
import { ensureUsername } from '../userAliases.js';
import { VISIBLE_COMMENT } from '../commentVisibility.js';

function isAdmin(req: FastifyRequest): Promise<boolean> {
  return activeAdmin(req).then(Boolean);
}

type ReactionTotals = Record<ReactionKind, number>;

function emptyTotals(): ReactionTotals {
  return { like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0, middle: 0, angry: 0, wow: 0, clap: 0, fire: 0 };
}

let commentDislikesReady: Promise<void> | null = null;

async function ensureCommentDislikesTable(): Promise<void> {
  const exec = (prisma as { $executeRaw?: unknown }).$executeRaw;
  if (typeof exec !== 'function') return;
  if (!commentDislikesReady) {
    commentDislikesReady = (async () => {
      await prisma.$executeRaw`
        CREATE TABLE IF NOT EXISTS comment_dislikes (
          comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (comment_id, user_id)
        )
      `;
      await prisma.$executeRaw`
        CREATE INDEX IF NOT EXISTS comment_dislikes_user_id_idx ON comment_dislikes(user_id)
      `;
    })().catch((err) => {
      commentDislikesReady = null;
      throw err;
    });
  }
  await commentDislikesReady;
}

type CommentVoteModel = {
  createMany?: (args: { data: Array<{ commentId: string; userId: string }>; skipDuplicates: boolean }) => Promise<unknown>;
  upsert: (args: {
    where: { commentId_userId: { commentId: string; userId: string } };
    create: { commentId: string; userId: string };
    update: Record<string, never>;
  }) => Promise<unknown>;
  deleteMany: (args: { where: { commentId: string; userId: string } }) => Promise<unknown>;
  count: (args: { where: { commentId: string } }) => Promise<number>;
  findFirst?: (args: { where: { commentId: string; userId: string }; select: { userId: true } }) => Promise<unknown>;
};

function commentVoteTable(kind: 'like' | 'dislike'): CommentVoteModel | undefined {
  return (prisma as unknown as Record<string, CommentVoteModel | undefined>)[
    kind === 'like' ? 'commentLike' : 'commentDislike'
  ];
}

async function commentVoteCounts(commentId: string): Promise<{ likes: number; dislikes: number }> {
  const likesTable = commentVoteTable('like');
  const dislikesTable = commentVoteTable('dislike');
  const [likes, dislikes] = await Promise.all([
    likesTable ? likesTable.count({ where: { commentId } }) : Promise.resolve(0),
    dislikesTable ? dislikesTable.count({ where: { commentId } }) : Promise.resolve(0),
  ]);
  return { likes, dislikes };
}

/**
 * Reactions are stored one row per (confession, telegram id, kind), so a feed
 * page needs one grouped query instead of a join per card.
 */
async function reactionTotals(confessionIds: string[]): Promise<Map<string, ReactionTotals>> {
  const totals = new Map<string, ReactionTotals>();
  if (confessionIds.length === 0) return totals;

  const groups = await prisma.$queryRaw<Array<{ confessionId: string; kind: string; count: number }>>`
    SELECT confession_id AS "confessionId", kind, COALESCE(SUM(count), COUNT(*))::int AS count
    FROM reactions
    WHERE confession_id IN (${Prisma.join(confessionIds)})
    GROUP BY confession_id, kind
  `;

  for (const group of groups) {
    const entry = totals.get(group.confessionId) ?? emptyTotals();
    if (group.kind in entry) entry[group.kind as ReactionKind] = group.count;
    totals.set(group.confessionId, entry);
  }
  return totals;
}

async function commentCounts(confessionIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (confessionIds.length === 0) return counts;

  // A reply counts only while its thread's top-level comment is published, as in the comment list.
  const groups = await prisma.$queryRaw<Array<{ confessionId: string; count: number }>>`
    SELECT c.confession_id AS "confessionId", COUNT(*)::int AS count
    FROM comments c
    LEFT JOIN comments p ON p.id = c.parent_id
    WHERE c.confession_id IN (${Prisma.join(confessionIds)})
      AND c.status = 'published'
      AND (c.parent_id IS NULL OR p.status = 'published')
    GROUP BY c.confession_id
  `;

  for (const group of groups) counts.set(group.confessionId, group.count);
  return counts;
}

/** Comments per page of a confession's comment list. */
const COMMENT_PAGE = 200;
/** A live check asks again for the last 30 s, so a comment saved slowly (or under a skewed clock) is never missed. */
const POLL_OVERLAP_MS = 30_000;

function errorShape(code: string, message: string) {
  return { error: { code, message, requestId: 'n/a' } };
}

interface PostingLimit {
  limit: 'burst' | 'daily';
  max: number;
  minutes: number;
}

/** The posting limit an author ran into (createPublishedConfession refuses with it), or null for any other error. */
function postingLimitOf(error: unknown): PostingLimit | null {
  if (!(error instanceof Error) || error.name !== 'PostingLimitError') return null;
  const { limit, max, minutes } = error as Error & Partial<Record<keyof PostingLimit, unknown>>;
  if ((limit !== 'burst' && limit !== 'daily') || typeof max !== 'number' || typeof minutes !== 'number') return null;
  return { limit, max, minutes };
}

function postingLimitShape({ limit, max, minutes }: PostingLimit) {
  const hours = minutes / 60;
  const span = Number.isInteger(hours) ? `${hours} hour${hours === 1 ? '' : 's'}` : `${minutes} minutes`;
  const message = limit === 'burst'
    ? `You've posted ${max} confessions in the last ${span}. Wait a few minutes, then try again. Your draft is still here.`
    : `You've posted ${max} confessions in the last ${span}, the most allowed. Try again later. Your draft is still here.`;
  const shape = errorShape(limit === 'burst' ? 'too_many_posts' : 'daily_post_limit', message);
  return { error: { ...shape.error, max, minutes } };
}

/*
 * Upload links are cheap to ask for, so each person gets a handful per ten
 * minutes. The count lives in memory, per server instance: a brake on scripted
 * abuse, not a precise quota.
 */
const UPLOAD_WINDOW_MS = 10 * 60 * 1000;
const UPLOADS_PER_WINDOW = 8;
const recentUploads = new Map<string, number[]>();

function allowUpload(owner: string, now = Date.now()): boolean {
  const recent = (recentUploads.get(owner) ?? []).filter((at) => now - at < UPLOAD_WINDOW_MS);
  if (recent.length >= UPLOADS_PER_WINDOW) {
    recentUploads.set(owner, recent);
    return false;
  }
  if (recentUploads.size >= 10_000) recentUploads.clear();
  recentUploads.set(owner, [...recent, now]);
  return true;
}

/* Each report can message every admin, so one person gets a handful per ten minutes. */
const REPORT_WINDOW_MS = 10 * 60 * 1000;
const REPORTS_PER_WINDOW = 5;

async function reportingTooFast(reporterId: string): Promise<boolean> {
  const recent = await prisma.report.count({
    where: { reporterId, createdAt: { gte: new Date(Date.now() - REPORT_WINDOW_MS) } },
  });
  return recent >= REPORTS_PER_WINDOW;
}

const TOO_MANY_REPORTS = 'You have sent several reports. Wait a few minutes before sending another.';

/*
 * A web visitor is a device id anyone can make up, as often as they like, so
 * theirs only message admins for a post that had no report waiting.
 */
async function worthAlerting(identity: { isTelegram: boolean }, confessionId: string): Promise<boolean> {
  if (identity.isTelegram) return true;
  return (await prisma.report.count({ where: { confessionId, status: 'open' } })) <= 1;
}

const publicFeedCache = new Map<string, { value: unknown; expires: number }>();
const PUBLIC_FEED_TTL_MS = 5_000;

/* Topic counts change slowly and are the same for everyone, so each instance keeps them for half a minute. */
let topicCountsCache: { value: TopicCounts; expires: number } | null = null;
const TOPIC_COUNTS_TTL_MS = 30_000;

interface TopicCounts {
  total: number;
  topics: Array<{ slug: string; count: number }>;
}

export const confessionRoutes: FastifyPluginAsync = async (app) => {
  // Public feed for the Telegram Mini App: published confessions only,
  // unless a dashboard admin token is present.
  app.get('/', async (req, reply) => {
    const q = req.query as { page?: string; pageSize?: string; status?: string; category?: string; search?: string; sort?: string };
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));
    const search = typeof q.search === 'string' ? q.search.trim().slice(0, 100) : '';
    const numberMatch = search.match(/^#?(\d+)$/);
    const searchNumber = numberMatch
      ? Number.isSafeInteger(Number(numberMatch[1])) ? Number(numberMatch[1]) : -1
      : null;
    const searchTerms = searchNumber === null ? search.split(/\s+/).filter(Boolean).slice(0, 8) : [];
    // "top" lists the confessions with the most reactions first (Browse's "Popular"); anything else is newest first.
    const sort = q.sort === 'top' ? 'top' : 'latest';
    const admin = await isAdmin(req);
    const cacheKey = `${page}:${pageSize}:${q.category ?? 'all'}:${search.toLowerCase()}:${sort}`;
    if (!admin) {
      const cached = publicFeedCache.get(cacheKey);
      if (cached && cached.expires > Date.now()) return cached.value;
    }
    // The public feed is the same for every student, so the edge can serve it for a few seconds
    // without asking the database. Staff views (other statuses) are never cached.
    if (!admin) reply.header('cache-control', 'public, s-maxage=10, stale-while-revalidate=50');

    const where = {
      status: admin && q.status ? q.status as never : 'published' as never,
      // A confession sent without a topic shows as "Other" in the app, so the Other topic lists it too.
      ...(q.category
        ? q.category === 'other'
          ? { OR: [{ category: { slug: 'other' } }, { categoryId: null }] }
          : { category: { slug: q.category } }
        : {}),
      ...(searchNumber !== null
        ? { confessionNumber: searchNumber }
        : searchTerms.length > 0
          ? {
              AND: searchTerms.map((term) => ({
                OR: [
                  { content: { contains: term, mode: 'insensitive' as const } },
                  { category: { is: { nameEn: { contains: term, mode: 'insensitive' as const } } } },
                  { category: { is: { nameAm: { contains: term, mode: 'insensitive' as const } } } },
                ],
              })),
            }
          : {}),
    };
    const [items, total] = await Promise.all([
      prisma.confession.findMany({
        where,
        orderBy: sort === 'top'
          ? [{ reactions: { _count: 'desc' as const } }, { createdAt: 'desc' as const }]
          : { createdAt: 'desc' as const },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          category: true,
          author: { select: { id: true, alias: true, gender: true } },
        },
      }),
      prisma.confession.count({ where }),
    ]);

    const rows = items as Array<{
      id: string;
      author?: { id: string; alias: string | null; gender?: string | null } | null;
      [key: string]: unknown;
    }>;
    const ids = rows.map((item: { id: string }) => item.id);
    const [reactions, comments] = await Promise.all([reactionTotals(ids), commentCounts(ids)]);

    const result = {
      items: await Promise.all(rows.map(async (item) => {
        const { author, authorId, moderatorNote, rejectionReason, ...publicItem } = item;
        return {
          ...publicItem,
          // Only staff get the author's account id and the moderators' notes; the console shows the notes.
          ...(admin ? { authorId, moderatorNote, rejectionReason } : {}),
          authorAlias: author ? author.alias ?? await ensureUsername(author.id) : null,
          authorGender: author?.gender === 'male' || author?.gender === 'female' ? author.gender : null,
          media: await mediaInfo(item.id),
          reactions: reactions.get(item.id) ?? emptyTotals(),
          comments: comments.get(item.id) ?? 0,
        };
      })),
      total,
      page,
      pageSize,
    };
    if (!admin) {
      if (publicFeedCache.size >= 100) publicFeedCache.clear();
      publicFeedCache.set(cacheKey, { value: result, expires: Date.now() + PUBLIC_FEED_TTL_MS });
    }
    return result;
  });

  // Browse's topic grid: how many published confessions each topic holds, and how many there are in all.
  app.get('/topics', async (_req, reply) => {
    reply.header('cache-control', 'public, s-maxage=30, stale-while-revalidate=300');
    if (topicCountsCache && topicCountsCache.expires > Date.now()) return topicCountsCache.value;
    const [total, withoutTopic, rows] = await Promise.all([
      prisma.confession.count({ where: { status: 'published' } }),
      prisma.confession.count({ where: { status: 'published', categoryId: null } }),
      prisma.category.findMany({
        orderBy: { sortOrder: 'asc' },
        select: { slug: true, _count: { select: { confessions: { where: { status: 'published' } } } } },
      }),
    ]);
    const value: TopicCounts = {
      total,
      // Confessions sent without a topic show as "Other" in the app, so they count there.
      topics: rows.map((row) => ({
        slug: row.slug,
        count: row._count.confessions + (row.slug === 'other' ? withoutTopic : 0),
      })),
    };
    topicCountsCache = { value, expires: Date.now() + TOPIC_COUNTS_TTL_MS };
    return value;
  });

  // The composer words its button by this: Publish while Auto-post is on, Send for review while it is off.
  app.get('/settings', async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    const communityStatsRecord = await readCommunityStatsRecord();
    const telegramMembers = await prisma.user.count({ where: { telegramId: { gt: 0n } } }).catch(() => 0);
    const publishedConfessions = typeof (prisma.confession as { count?: unknown }).count === 'function'
      ? await (prisma.confession as { count: (args: unknown) => Promise<number> }).count({ where: { status: 'published' } }).catch(() => 0)
      : 0;
    const commentDelegate = (prisma as unknown as { comment?: { count?: (args: unknown) => Promise<number> } }).comment;
    const replies = typeof commentDelegate?.count === 'function'
      ? await commentDelegate.count({ where: { status: 'published' } }).catch(() => 0)
      : 0;
    const boards = typeof (prisma.category as { count?: unknown }).count === 'function'
      ? await (prisma.category as { count: (args?: unknown) => Promise<number> }).count({}).catch(() => 0)
      : 0;
    const elapsedHours = communityStatsRecord.updatedAt
      ? Math.max(0, Math.floor((Date.now() - new Date(communityStatsRecord.updatedAt).getTime()) / 3_600_000))
      : 0;
    const publicCommunityCount = communityStatsRecord.configured
      ? communityStatsRecord.stats.count + elapsedHours * communityStatsRecord.stats.hourlyIncrease
      : telegramMembers;
    return {
      autoPublish: await readAutoPublish(),
      communityStats: {
        enabled: communityStatsRecord.stats.enabled,
        count: publicCommunityCount,
      },
      publicStats: { confessions: publishedConfessions, replies, boards },
      homeHero: await readHomeHero(),
    };
  });

  // "My confessions" keeps its list on the device; this tells it what happened to each post since.
  app.get('/mine', async (req, reply) => {
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    }
    reply.header('cache-control', 'no-store');
    const user = await prisma.user.findUnique({ where: { telegramId: identity.telegramId }, select: { id: true } });
    if (!user) return { items: [] };
    const items = await prisma.confession.findMany({
      where: { authorId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, status: true, confessionNumber: true },
    });
    // How many visible comments each one has, so My confessions shows the real number.
    const comments = await commentCounts(items.map((item) => item.id));
    return { items: items.map((item) => ({ ...item, comments: comments.get(item.id) ?? 0 })) };
  });

  app.get('/:id/media', async (req, reply) => {
    const { id } = req.params as { id: string };
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || (confession.status !== 'published' && !(await isAdmin(req)))) {
      return reply.status(404).send(errorShape('not_found', 'That attachment is not available.'));
    }
    return sendMedia(id, req, reply);
  });

  // Step one of attaching a file: a presigned link for sending it straight to
  // storage. Answers { mode: 'inline' } when files are stored on disk, in which
  // case the client sends the file inside the confession request as before.
  app.post('/uploads', async (req, reply) => {
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try attaching the file again.'));
    }
    const body = (req.body ?? {}) as { mime?: unknown; size?: unknown };
    const problem = uploadRequestProblem(body.mime, body.size);
    if (problem) return reply.status(400).send(errorShape('validation_error', problem));
    // Direct uploads need a Telegram-signed identity. A browser-made anonymous id
    // costs nothing to rotate, which would let anyone fill the bucket with files
    // that are never submitted. Browsers keep the inline path (and its size limit).
    if (!identity.isTelegram) return { mode: 'inline' };

    const user = await prisma.user.findUnique({ where: { telegramId: identity.telegramId }, select: { isBanned: true } });
    if (user?.isBanned) {
      return reply.status(403).send(errorShape('banned', 'You cannot post right now.'));
    }
    const owner = identity.telegramId.toString();
    if (!allowUpload(owner)) {
      return reply.status(429).send(errorShape('rate_limited', 'Too many attachments in a short time. Wait a few minutes and try again.'));
    }
    const slot = await createUploadSlot({ owner, mime: body.mime as MediaMime, size: body.size as number, secret: env.JWT_SECRET });
    return slot ?? { mode: 'inline' };
  });

  app.post('/', { bodyLimit: 29 * 1024 * 1024 }, async (req, reply) => {
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try posting again.'));
    }
    const parsed = submitConfessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Invalid input'));
    }
    const upload = parsed.data.upload ?? null;
    if (upload && parsed.data.media) {
      return reply.status(400).send(errorShape('validation_error', 'Attach one file only.'));
    }
    if (upload && !verifyUploadToken(upload.token, upload.id, identity.telegramId.toString(), env.JWT_SECRET)) {
      return reply.status(400).send(errorShape('upload_expired', 'The attachment upload expired. Attach the file again and resend.'));
    }
    let media;
    try {
      media = parsed.data.media ? decodeMedia(parsed.data.media) : null;
    } catch (error) {
      return reply.status(400).send(errorShape('validation_error', (error as Error).message));
    }

    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape('banned', 'You cannot post right now.'));
    }
    await ensureUsername(user.id);

    // A direct upload's id becomes the confession's id, so the stored file needs
    // no extra column. Resending the same upload (a retry after a dropped
    // connection) returns the confession that already exists.
    if (upload) {
      const existing = await prisma.confession.findUnique({
        where: { id: upload.id },
        select: { id: true, status: true, confessionNumber: true, createdAt: true, authorId: true },
      });
      if (existing) {
        if (existing.authorId !== user.id) {
          return reply.status(409).send(errorShape('upload_used', 'That attachment was already used. Attach the file again.'));
        }
        return reply.status(201).send({
          id: existing.id,
          status: existing.status,
          confessionNumber: existing.confessionNumber,
          createdAt: existing.createdAt,
        });
      }
      try {
        // Checks the file landed and matches its type; the admin alert reads its details later.
        await claimUpload(upload.id);
      } catch (error) {
        if (error instanceof MediaError) return reply.status(400).send(errorShape('validation_error', error.message));
        throw error;
      }
    }

    const category = parsed.data.categorySlug
      ? await prisma.category.findUnique({ where: { slug: parsed.data.categorySlug } })
      : null;
    const id = upload?.id ?? randomUUID();
    if (media) await saveMedia(id, media);
    const fields = {
      id,
      content: parsed.data.content,
      language: parsed.data.language ?? identity.language,
      authorId: user.id,
      categoryId: category?.id ?? null,
    };
    try {
      if (!identity.isTelegram) {
        // A browser identity is a device id anyone can make up, so it can't publish on its own or
        // message every student: its post waits in the review queue, and only the admins hear of it.
        const confession = await prisma.confession.create({
          data: { ...fields, status: 'pending' },
          select: { id: true, status: true, createdAt: true },
        });
        inBackground(notifyAdminsNewSubmission({ confessionId: confession.id, source: 'web' }));
        return reply.status(201).send({
          id: confession.id,
          status: confession.status,
          confessionNumber: null,
          createdAt: confession.createdAt,
        });
      }

      if (!(await readAutoPublish())) {
        // Auto-post is off in the staff console: the post waits for an admin's approval. Approving it
        // numbers it, tells the author and alerts subscribers (routes/moderation.ts).
        const { confession } = await createPendingConfession(fields);
        inBackground(notifyReceived({ telegramId: user.telegramId, language: user.language }));
        inBackground(notifyAdminsNewSubmission({ confessionId: confession.id, source: 'miniapp' }));
        return reply.status(201).send({
          id: confession.id,
          status: confession.status,
          confessionNumber: null,
          createdAt: confession.createdAt,
        });
      }

      const { confession, number } = await createPublishedConfession(fields);
      inBackground(notifyPublished({ telegramId: user.telegramId, language: user.language, number }));
      inBackground(notifyNewConfessionToUsers({
        confessionId: confession.id,
        number,
        content: confession.content,
        categoryEn: category?.nameEn ?? null,
        categoryAm: category?.nameAm ?? null,
        authorTelegramId: user.telegramId,
      }));
      // Nobody reviews a post before it goes live, so admins see each one, in full, as it is published.
      inBackground(notifyAdminsNewSubmission({ confessionId: confession.id, source: 'miniapp' }));
      return reply.status(201).send({
        id: confession.id,
        status: confession.status,
        confessionNumber: number,
        createdAt: confession.createdAt,
      });
    } catch (error) {
      // An inline file is removed with the failed confession. A direct upload is
      // kept so the same upload can be resent.
      if (media) await removeMedia(id);
      const limit = postingLimitOf(error);
      if (limit) return reply.status(429).send(postingLimitShape(limit));
      throw error;
    }
  });

  app.patch('/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try editing your confession.'));
    }

    const parsed = editConfessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Invalid input'));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true },
    });
    if (!user) return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));

    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { authorId: true, status: true },
    });
    if (!confession || confession.authorId !== user.id) {
      return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));
    }
    if (confession.status !== 'pending') {
      // A live post keeps the text its reactions and replies answered; its author can delete it instead.
      return reply.status(409).send(errorShape(
        'not_editable',
        confession.status === 'published'
          ? 'A published confession can’t be edited. You can delete it and post it again.'
          : 'Only confessions still awaiting review can be edited.',
      ));
    }
    if (parsed.data.content.length < 10 && !(await mediaInfo(id))) {
      return reply.status(400).send(errorShape('validation_error', 'A text-only confession must be at least 10 characters.'));
    }

    const category = parsed.data.categorySlug
      ? await prisma.category.findUnique({ where: { slug: parsed.data.categorySlug }, select: { id: true } })
      : null;
    if (parsed.data.categorySlug && !category) {
      return reply.status(400).send(errorShape('validation_error', 'Choose a valid category.'));
    }
    const changed = await prisma.confession.updateMany({
      where: { id, authorId: user.id, status: 'pending' },
      data: { content: parsed.data.content, categoryId: category?.id ?? null },
    });
    if (changed.count !== 1) {
      return reply.status(409).send(errorShape('not_editable', 'This confession is no longer awaiting review.'));
    }
    return { id, content: parsed.data.content, categorySlug: parsed.data.categorySlug };
  });

  app.delete('/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try deleting your confession.'));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true },
    });
    if (!user) return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));

    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { authorId: true, status: true },
    });
    if (!confession || confession.authorId !== user.id) {
      return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));
    }
    // Posts go live without review, so an author can take back a published one as well as a waiting one.
    if (confession.status !== 'pending' && confession.status !== 'published' && confession.status !== 'removed') {
      return reply.status(409).send(errorShape('not_deletable', 'This confession can no longer be deleted.'));
    }
    if (confession.status !== 'removed') {
      const changed = await prisma.confession.updateMany({
        where: { id, authorId: user.id, status: { in: ['pending', 'published'] } },
        data: { status: 'removed' },
      });
      if (changed.count !== 1) {
        return reply.status(409).send(errorShape('not_deletable', 'This confession can no longer be deleted.'));
      }
    }

    // Keep deletion idempotent so a retry can finish media cleanup after a transient storage error.
    await removeMedia(id);
    return reply.status(204).send();
  });

  // Toggle one reaction of a given kind for the current Telegram user.
  app.post('/:id/reactions', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = reactionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', 'Pick a reaction from the list.'));
    }

    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try reacting again.'));
    }

    const confession = await prisma.confession.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!confession || confession.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));
    }

    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true, isBanned: true },
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape('banned', 'You cannot react right now.'));
    }

    const staffAccess = await botStaffAccessFor(identity.telegramId);
    let active = false;
    await prisma.$transaction(async (tx) => {
      if (staffAccess.isStaff) {
        await tx.reaction.upsert({
          where: {
            confessionId_telegramId_kind: {
              confessionId: id,
              telegramId: identity.telegramId,
              kind: parsed.data.kind,
            },
          },
          update: { count: { increment: 1 } },
          create: { confessionId: id, telegramId: identity.telegramId, kind: parsed.data.kind, count: 1 },
        });
        active = true;
        return;
      }
      // Serialize toggles for this user/post pair so concurrent kinds cannot survive together.
      // $executeRaw, not $queryRaw: the lock function returns `void`, a column Prisma cannot read.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}), hashtext(${identity.telegramId.toString()}))`;
      const open = await tx.reaction.findMany({
        where: { confessionId: id, telegramId: identity.telegramId },
        select: { kind: true },
      });
      active = !(open as Array<{ kind: string }>).some((row) => row.kind === parsed.data.kind);
      await tx.reaction.deleteMany({ where: { confessionId: id, telegramId: identity.telegramId } });
      if (active) {
        await tx.reaction.create({
          data: { confessionId: id, telegramId: identity.telegramId, kind: parsed.data.kind },
        });
      }
    });

    const totals = (await reactionTotals([id])).get(id) ?? emptyTotals();
    return { active, kind: parsed.data.kind, reactions: totals };
  });

  app.get('/:id/comments', async (req, reply) => {
    const { id } = req.params as { id: string };
    // `cursor` goes on after a comment; `since` asks only for comments written since a time (a live check).
    const query = commentListQuerySchema.safeParse(req.query ?? {});
    if (!query.success) {
      return reply.status(400).send(errorShape('validation_error', query.error.issues[0]?.message ?? 'Invalid input'));
    }
    const { cursor, since } = query.data;
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true, authorId: true } });
    if (!confession || (confession.status !== 'published' && !(await isAdmin(req)))) {
      return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));
    }

    const identity = identityFrom(req as never);
    const viewer = identity
      ? await prisma.user.findUnique({
          where: { telegramId: identity.telegramId },
          select: { id: true },
        })
      : null;
    // Read before the query: the next live check starts from here, less the overlap.
    const asOf = Date.now();
    await ensureCommentDislikesTable();
    const rows = await prisma.comment.findMany({
      where: { confessionId: id, ...VISIBLE_COMMENT, ...(since ? { createdAt: { gte: new Date(since) } } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      // One more than a page tells whether another page follows.
      take: COMMENT_PAGE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        content: true,
        createdAt: true,
        asConfessor: true,
        parentId: true,
        replyToId: true,
        mediaKind: true,
        mediaMime: true,
        mediaSeconds: true,
        author: { select: { id: true, alias: true } },
        _count: { select: { likes: true, dislikes: true } },
        // Whether the viewer liked or disliked each comment, in the same query.
        ...(viewer
          ? {
              likes: { where: { userId: viewer.id }, select: { userId: true } },
              dislikes: { where: { userId: viewer.id }, select: { userId: true } },
            }
          : {}),
      },
    });
    const items = rows.slice(0, COMMENT_PAGE);
    return {
      items: await Promise.all(items.map(async (item) => {
        const { author, _count, likes, dislikes, asConfessor, parentId, replyToId, mediaKind, mediaMime, mediaSeconds, ...publicItem } = item as typeof item & {
          likes?: Array<{ userId: string }>;
          dislikes?: Array<{ userId: string }>;
          _count?: { likes?: number; dislikes?: number };
          mediaKind?: string | null;
          mediaMime?: string | null;
          mediaSeconds?: number | null;
        };
        return {
          ...publicItem,
          // An Author comment never carries the confessor's username.
          authorAlias: asConfessor || !author ? null : author.alias ?? await ensureUsername(author.id),
          mine: Boolean(viewer && author?.id === viewer.id),
          asConfessor: asConfessor ?? false,
          parentId: parentId ?? null,
          replyToId: replyToId ?? null,
          media: mediaKind ? { kind: mediaKind, mime: mediaMime ?? null, seconds: mediaSeconds ?? null } : null,
          likes: _count?.likes ?? 0,
          dislikes: _count?.dislikes ?? 0,
          liked: Boolean(likes?.length),
          disliked: Boolean(dislikes?.length),
        };
      })),
      viewerIsAuthor: Boolean(viewer && confession.authorId === viewer.id),
      // Where the next page starts, or null on the last page.
      nextCursor: rows.length > COMMENT_PAGE ? items[COMMENT_PAGE - 1]?.id ?? null : null,
      // Where the next live check starts: the server's clock, never the phone's.
      pollFrom: new Date(asOf - POLL_OVERLAP_MS).toISOString(),
    };
  });

  app.get('/:id/comments/:commentId/media', async (req, reply) => {
    const { id, commentId } = req.params as { id: string; commentId: string };
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That attachment is not available.'));
    }
    const comment = await prisma.comment.findFirst({
      where: { id: commentId, confessionId: id, ...VISIBLE_COMMENT, mediaKind: { not: null } },
      select: { id: true },
    });
    if (!comment) {
      return reply.status(404).send(errorShape('not_found', 'That attachment is not available.'));
    }
    return sendCommentMedia(commentId, req, reply);
  });

  app.patch('/:id/comments/:commentId', async (req, reply) => {
    const { id, commentId } = req.params as { id: string; commentId: string };
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try editing your comment.'));
    }
    const parsed = commentEditSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Invalid input'));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true },
    });
    if (!user) return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    }
    const changed = await prisma.comment.updateMany({
      where: { id: commentId, confessionId: id, authorId: user.id, status: 'published' },
      data: { content: parsed.data.content },
    });
    if (changed.count !== 1) return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    return { id: commentId, content: parsed.data.content };
  });

  app.delete('/:id/comments/:commentId', async (req, reply) => {
    const { id, commentId } = req.params as { id: string; commentId: string };
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try deleting your comment.'));
    }
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true },
    });
    if (!user) return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    }
    const removed = await prisma.comment.updateMany({
      where: { id: commentId, confessionId: id, authorId: user.id, status: 'published' },
      data: { status: 'removed' },
    });
    if (removed.count !== 1) return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    inBackground(removeCommentMedia(commentId).catch(() => undefined));
    return reply.status(204).send();
  });

  const setCommentVote = async (
    req: FastifyRequest,
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
    kind: 'like' | 'dislike',
  ) => {
    const { id, commentId } = req.params as { id: string; commentId: string };
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    }
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession || confession.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    }
    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true, isBanned: true },
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape('banned', 'You cannot react to comments right now.'));
    }
    const comment = await prisma.comment.findFirst({
      where: { id: commentId, confessionId: id, ...VISIBLE_COMMENT },
      select: { id: true },
    });
    if (!comment) return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));

    await ensureCommentDislikesTable();
    const opposite = commentVoteTable(kind === 'like' ? 'dislike' : 'like');
    const target = commentVoteTable(kind)!;
    if (opposite) await opposite.deleteMany({ where: { commentId, userId: user.id } });
    if (typeof target.createMany === 'function') {
      await target.createMany({
        data: [{ commentId, userId: user.id }],
        skipDuplicates: true,
      });
    } else {
      await target.upsert({
        where: { commentId_userId: { commentId, userId: user.id } },
        create: { commentId, userId: user.id },
        update: {},
      });
    }
    const counts = await commentVoteCounts(commentId);
    return { ...counts, liked: kind === 'like', disliked: kind === 'dislike' };
  };

  const clearCommentVote = async (
    req: FastifyRequest,
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
    kind: 'like' | 'dislike',
  ) => {
    const { commentId } = req.params as { id: string; commentId: string };
    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try again.'));
    }
    await ensureCommentDislikesTable();
    const user = await prisma.user.findUnique({
      where: { telegramId: identity.telegramId },
      select: { id: true },
    });
    const target = commentVoteTable(kind);
    const opposite = commentVoteTable(kind === 'like' ? 'dislike' : 'like');
    if (user && target) await target.deleteMany({ where: { commentId, userId: user.id } });
    const hasOpposite = Boolean(
      user && typeof opposite?.findFirst === 'function'
        ? await opposite.findFirst({ where: { commentId, userId: user.id }, select: { userId: true } })
        : false,
    );
    const counts = await commentVoteCounts(commentId);
    return {
      ...counts,
      liked: kind === 'dislike' ? hasOpposite : false,
      disliked: kind === 'like' ? hasOpposite : false,
    };
  };

  // One like or dislike per person per comment, counted for everyone and mutually exclusive.
  app.put('/:id/comments/:commentId/like', (req, reply) => setCommentVote(req, reply, 'like'));
  app.delete('/:id/comments/:commentId/like', (req, reply) => clearCommentVote(req, reply, 'like'));
  app.put('/:id/comments/:commentId/dislike', (req, reply) => setCommentVote(req, reply, 'dislike'));
  app.delete('/:id/comments/:commentId/dislike', (req, reply) => clearCommentVote(req, reply, 'dislike'));

  app.post('/:id/comments', { bodyLimit: 5 * 1024 * 1024 }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Invalid input'));
    }

    let decodedMedia: ReturnType<typeof decodeCommentMedia> | null = null;
    if (parsed.data.media) {
      try {
        decodedMedia = decodeCommentMedia(parsed.data.media);
      } catch (error) {
        if (error instanceof CommentMediaError) {
          return reply.status(400).send(errorShape('validation_error', error.message));
        }
        throw error;
      }
    }

    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try commenting again.'));
    }

    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { status: true, confessionNumber: true, authorId: true },
    });
    if (!confession || confession.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));
    }

    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true, isBanned: true },
    });
    if (user.isBanned) {
      return reply.status(403).send(errorShape('banned', 'You cannot comment right now.'));
    }
    const recentBefore = await prisma.comment.count({
      where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - COMMENT_FLOOD_LIMIT.windowMs) } },
    });
    if (recentBefore >= COMMENT_FLOOD_LIMIT.count) {
      return reply.status(429).send(errorShape('comment_rate_limited', "You're commenting very fast. Wait a moment, then send it again."));
    }
    const asConfessor = parsed.data.asConfessor === true;
    if (asConfessor && confession.authorId !== user.id) {
      return reply.status(403).send(errorShape('forbidden', 'Only the confessor can reply as Author.'));
    }

    const commentId = randomUUID();
    if (decodedMedia) {
      await saveCommentMedia(commentId, decodedMedia);
    }

    const runInsert = async (tx: Pick<typeof prisma, 'comment' | '$executeRaw'>) => {
      if (typeof (tx as { $executeRaw?: unknown }).$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('comment-flood'), hashtext(${user.id}))`;
      }
      const recent = await tx.comment.count({
        where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - COMMENT_FLOOD_LIMIT.windowMs) } },
      });
      if (recent >= COMMENT_FLOOD_LIMIT.count) {
        return { error: { status: 429, code: 'comment_rate_limited', message: "You're commenting very fast. Wait a moment, then send it again." } } as const;
      }

      // A reply answers a visible comment on this confession. Answering a reply joins its thread,
      // so threads stay one level deep.
      let parentId: string | null = null;
      let replyToId: string | null = null;
      if (parsed.data.replyToId) {
        const target = await tx.comment.findFirst({
          where: { id: parsed.data.replyToId, confessionId: id, ...VISIBLE_COMMENT },
          select: { id: true, parentId: true },
        });
        if (!target) {
          return { error: { status: 404, code: 'not_found', message: 'That comment is not available any more.' } } as const;
        }
        parentId = target.parentId ?? target.id;
        replyToId = target.id;
      }

      const comment = await tx.comment.create({
        data: {
          ...(decodedMedia ? { id: commentId } : {}),
          confessionId: id,
          authorId: user.id,
          content: parsed.data.content,
          parentId,
          replyToId,
          asConfessor,
          ...(decodedMedia
            ? {
                mediaKind: decodedMedia.info.kind,
                mediaMime: decodedMedia.info.mime,
                mediaSeconds: decodedMedia.info.seconds ?? null,
              }
            : {}),
        },
        select: { id: true, content: true, createdAt: true },
      });
      return { comment, parentId, replyToId } as const;
    };

    let created;
    try {
      created = typeof (prisma as { $transaction?: unknown }).$transaction === 'function'
        ? await prisma.$transaction((tx) => runInsert(tx))
        : await runInsert(prisma);
    } catch (error) {
      if (decodedMedia) await removeCommentMedia(commentId).catch(() => undefined);
      throw error;
    }

    if ('error' in created && created.error) {
      if (decodedMedia) await removeCommentMedia(commentId).catch(() => undefined);
      return reply.status(created.error.status).send(errorShape(created.error.code, created.error.message));
    }

    const { comment, parentId, replyToId } = created;
    const authorAlias = asConfessor ? null : await ensureUsername(user.id);

    if (decodedMedia) {
      inBackground(alertAdminsCommentMedia(comment.id));
    }
    // A browser identity is a free, random device id, so its comments message nobody in Telegram.
    if (identity.isTelegram) {
      inBackground(notifyCommentPosted({
        telegramId: identity.telegramId,
        language: identity.language,
        number: confession.confessionNumber,
      }));
      // The confessor hears about new comments, and a comment's writer hears about replies to it.
      inBackground(notifyCommentActivity(comment.id));
    }
    return reply.status(201).send({
      id: comment.id,
      content: comment.content,
      createdAt: comment.createdAt,
      authorAlias,
      mine: true,
      asConfessor,
      parentId,
      replyToId,
      media: decodedMedia
        ? { kind: decodedMedia.info.kind, mime: decodedMedia.info.mime, seconds: decodedMedia.info.seconds ?? null }
        : null,
      likes: 0,
      dislikes: 0,
      liked: false,
      disliked: false,
    });
  });

  app.post('/:id/comments/:commentId/report', async (req, reply) => {
    const { id, commentId } = req.params as { id: string; commentId: string };
    const body = req.body as { reason?: unknown; note?: unknown } | undefined;
    const parsed = reportSchema.safeParse({
      confessionId: id,
      reason: body?.reason,
      details: body?.note,
    });
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Invalid report.'));
    }

    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Open this app to report a comment.'));
    }
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { status: true, confessionNumber: true },
    });
    if (!confession || confession.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    }
    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: { id: true, confessionId: true, content: true, status: true, mediaKind: true, mediaSeconds: true },
    });
    if (!comment || comment.confessionId !== id || comment.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That comment is not available.'));
    }

    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true },
    });
    if (await reportingTooFast(user.id)) {
      return reply.status(429).send(errorShape('rate_limited', TOO_MANY_REPORTS));
    }
    const mediaNote = comment.mediaKind === 'photo'
      ? '[Photo attachment]'
      : comment.mediaKind === 'voice'
        ? `[Voice note${comment.mediaSeconds ? ` (${comment.mediaSeconds}s)` : ''}]`
        : '';
    const details = [
      `Comment ID: ${comment.id}`,
      comment.content ? `Comment: ${comment.content}` : '',
      mediaNote,
      parsed.data.details ? `Reporter note: ${parsed.data.details}` : '',
    ].filter(Boolean).join('\n').slice(0, 1000);
    const report = await prisma.report.create({
      data: {
        confessionId: id,
        reporterId: user.id,
        reason: parsed.data.reason,
        details,
      },
      select: { id: true, status: true, createdAt: true },
    });
    if (await worthAlerting(identity, id)) {
      inBackground(notifyAdminsNewReport({
        number: confession.confessionNumber,
        reason: parsed.data.reason,
        details,
      }));
    }
    return reply.status(201).send(report);
  });

  app.post('/:id/report', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as { reason?: unknown; note?: unknown } | undefined;
    const reasonMap: Record<string, string> = {
      identifies: 'privacy_violation',
      harmful: 'self_harm',
      spam: 'other',
      explicit: 'other',
      offtopic: 'other',
    };
    const rawReason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const mappedReason = reasonMap[rawReason] ?? rawReason;
    const parsed = reportSchema.safeParse({
      confessionId: id,
      reason: mappedReason,
      details: body?.note,
    });
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Invalid report.'));
    }

    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Open this app to report.'));
    }

    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { status: true, confessionNumber: true },
    });
    if (!confession || confession.status !== 'published') {
      return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));
    }

    const user = await prisma.user.upsert({
      where: { telegramId: identity.telegramId },
      update: telegramProfileData(identity),
      create: { telegramId: identity.telegramId, language: identity.language, ...telegramProfileData(identity) },
      select: { id: true },
    });
    if (await reportingTooFast(user.id)) {
      return reply.status(429).send(errorShape('rate_limited', TOO_MANY_REPORTS));
    }
    const report = await prisma.report.create({
      data: {
        confessionId: id,
        reporterId: user.id,
        reason: parsed.data.reason,
        details: parsed.data.details,
      },
      select: { id: true, status: true, createdAt: true },
    });
    if (await worthAlerting(identity, id)) {
      inBackground(notifyAdminsNewReport({
        number: confession.confessionNumber,
        reason: parsed.data.reason,
        details: parsed.data.details ?? null,
      }));
    }
    return reply.status(201).send(report);
  });
};
