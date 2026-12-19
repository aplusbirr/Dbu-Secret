import { randomBytes } from 'node:crypto';
import { FastifyPluginAsync } from 'fastify';
import { Prisma, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma, PUBLISHING_SETTING_ID, readAutoPublish } from '@dbu/database';
import {
  BOT_ADMIN_MAX,
  DEFAULT_BOT_MENU_CONFIG,
  normalizeTelegramId,
  normalizeTelegramUsername,
  validateBotAdminInput,
  validateBotMenuConfig,
  type BotAdminAlerts,
  type BotAdminRecord,
  type BotAdminRole,
} from '@dbu/shared';
import { activeAdmin } from '../staffAuth.js';
import { env } from '../env.js';
import { botOwnerBigInts, isBotOwnerTelegramId, readBotAdminsConfig, withBotAdminsLock, writeBotAdminsConfig } from '../botAdmins.js';
import { VISIBLE_COMMENT } from '../commentVisibility.js';
import { emptyTally, postTallies } from '../queueDetails.js';
import { reactionsReceived } from '../reactionStats.js';
import { lookupTelegramAccount, sendStaffMessage, STAFF_MESSAGE_MAX } from '../telegramAccount.js';
import { commentMediaLink, removeCommentMedia, sendCommentMedia } from '../commentMedia.js';
import {
  COMMUNITY_STATS_SETTING_ID,
  readCommunityStatsRecord,
  writeCommunityStats,
  type CommunityStats,
} from '../communityStats.js';
import { HOME_HERO_SETTING_ID, readHomeHero, writeHomeHero } from '../homeHero.js';

const PAGE_SIZE = 25;

/**
 * Accounts verified by Telegram (the Mini App's signed initData, or the bot)
 * carry their real, positive Telegram ID. Visitors from a plain browser get a
 * negative ID derived from a random device ID, so nobody vouches for them.
 */
const KINDS = ['all', 'telegram', 'web'] as const;
type Kind = (typeof KINDS)[number];

function kindFilter(kind: Kind): Prisma.UserWhereInput {
  if (kind === 'telegram') return { telegramId: { gt: 0n } };
  if (kind === 'web') return { telegramId: { lt: 0n } };
  return {};
}

function errorShape(code: string, message: string) {
  return { error: { code, message, requestId: 'n/a' } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPLY_STATUSES = ['published', 'removed', 'all'] as const;
type ReplyStatus = (typeof REPLY_STATUSES)[number];
const CLEANUP_STATUSES = ['all', 'pending', 'under_review', 'revision_requested', 'approved', 'rejected', 'published'] as const;
const CLEANUP_SOURCES = ['all', 'telegram', 'web'] as const;
type CleanupStatus = (typeof CLEANUP_STATUSES)[number];
type CleanupSource = (typeof CLEANUP_SOURCES)[number];

interface CleanupFilters {
  status: CleanupStatus;
  source: CleanupSource;
  category: string | null;
  searchNumber: number | null;
  searchTerms: string[];
  from: Date | null;
  to: Date | null;
}

function parseDay(value: unknown): Date | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? undefined : date;
}

function parseCleanupFilters(input: unknown): CleanupFilters | string {
  const value = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const status = value.status === undefined ? 'published' : value.status;
  const source = value.source === undefined ? 'all' : value.source;
  if (typeof status !== 'string' || !(CLEANUP_STATUSES as readonly string[]).includes(status)) {
    return 'Choose all active confessions or one valid status.';
  }
  if (typeof source !== 'string' || !(CLEANUP_SOURCES as readonly string[]).includes(source)) {
    return 'Choose all sources, Telegram, or browser.';
  }

  const searchValue = value.search === undefined || value.search === null ? '' : value.search;
  if (typeof searchValue !== 'string') return 'Search must be text.';
  const search = searchValue.trim();
  if (search.length > 100) return 'Search must be 100 characters or fewer.';
  const numberMatch = /^#?(\d+)$/.exec(search);
  const searchNumber = numberMatch ? Number(numberMatch[1]) : null;
  if (numberMatch && (searchNumber === null || !Number.isSafeInteger(searchNumber) || searchNumber < 1)) {
    return 'Enter a valid confession number.';
  }
  const searchTerms = searchNumber === null && search ? search.split(/\s+/) : [];
  if (searchTerms.length > 8) return 'Search can contain at most 8 words.';

  const month = value.month === undefined || value.month === '' ? null : value.month;
  const fromValue = value.from === undefined || value.from === '' ? null : value.from;
  const toValue = value.to === undefined || value.to === '' ? null : value.to;
  if (month !== null && (fromValue !== null || toValue !== null)) {
    return 'Choose a month or a date range, not both.';
  }

  let from: Date | null = null;
  let to: Date | null = null;
  if (month !== null) {
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return 'Choose a valid month.';
    }
    from = new Date(`${month}-01T00:00:00.000Z`);
    to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  } else {
    const parsedFrom = parseDay(fromValue);
    const parsedTo = parseDay(toValue);
    if (parsedFrom === undefined || parsedTo === undefined) return 'Dates must be valid calendar dates.';
    from = parsedFrom;
    to = parsedTo ? new Date(parsedTo.getTime() + 24 * 60 * 60 * 1000) : null;
    if (from && parsedTo && from > parsedTo) return 'The start date must be on or before the end date.';
  }

  const categoryValue = value.category === undefined || value.category === 'all' || value.category === '' ? null : value.category;
  if (categoryValue !== null && categoryValue !== 'none' &&
    (typeof categoryValue !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(categoryValue))) {
    return 'Choose a valid category.';
  }

  return {
    status: status as CleanupStatus,
    source: source as CleanupSource,
    category: categoryValue as string | null,
    searchNumber,
    searchTerms,
    from,
    to,
  };
}

function cleanupWhere(filters: CleanupFilters): Prisma.ConfessionWhereInput {
  return {
    status: filters.status === 'all' ? { not: 'removed' } : filters.status,
    ...(filters.from || filters.to
      ? {
          createdAt: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.to ? { lt: filters.to } : {}),
          },
        }
      : {}),
    ...(filters.category === 'none'
      ? { categoryId: null }
      : filters.category
        ? { category: { is: { slug: filters.category } } }
        : {}),
    ...(filters.searchNumber !== null
      ? { confessionNumber: filters.searchNumber }
      : filters.searchTerms.length
        ? {
            AND: filters.searchTerms.map((term) => ({
              content: { contains: term, mode: 'insensitive' as const },
            })),
          }
        : {}),
    ...(filters.source === 'telegram'
      ? { author: { is: { telegramId: { gt: 0n } } } }
      : filters.source === 'web'
        ? { author: { is: { telegramId: { lt: 0n } } } }
        : {}),
  };
}

const commenterSelect = {
  id: true,
  alias: true,
  telegramId: true,
  telegramUsername: true,
  telegramFirstName: true,
  telegramLastName: true,
  isBanned: true,
} satisfies Prisma.UserSelect;

type CommenterRow = Prisma.UserGetPayload<{ select: typeof commenterSelect }>;

/** Who wrote a reply, as admins see it. Only Telegram-verified accounts get a name, @username and ID; bot owners stay hidden. */
function commenterView(author: CommenterRow | null) {
  if (!author) return null;
  if (isBotOwnerTelegramId(author.telegramId)) {
    return {
      id: author.id,
      alias: author.alias,
      name: null,
      username: null,
      telegramId: null,
      kind: 'web' as const,
      isBanned: author.isBanned,
    };
  }
  const telegram = author.telegramId > 0n;
  return {
    id: author.id,
    alias: author.alias,
    name: telegram ? [author.telegramFirstName, author.telegramLastName].filter(Boolean).join(' ') || null : null,
    username: telegram ? author.telegramUsername : null,
    telegramId: telegram ? String(author.telegramId) : null,
    kind: telegram ? ('telegram' as const) : ('web' as const),
    isBanned: author.isBanned,
  };
}

const replyToSelect = {
  id: true,
  content: true,
  asConfessor: true,
  author: { select: { alias: true } },
} satisfies Prisma.CommentSelect;

type ReplyToRow = Prisma.CommentGetPayload<{ select: typeof replyToSelect }>;

/**
 * The comment a reply answers, so admins can judge the reply in context. A comment posted as Author
 * never shows the confessor's alias here either.
 */
function replyContext(replyTo: ReplyToRow | null | undefined) {
  if (!replyTo) return null;
  return {
    id: replyTo.id,
    // Counted in characters, so an emoji or Amharic letter is never cut in half.
    excerpt: Array.from(replyTo.content).slice(0, 140).join(''),
    alias: replyTo.asConfessor ? null : replyTo.author?.alias ?? null,
    asConfessor: replyTo.asConfessor,
  };
}

async function staffCommentMedia(comment: {
  id: string;
  confessionId: string;
  mediaKind?: string | null;
  mediaMime?: string | null;
  mediaSeconds?: number | null;
}) {
  if (!comment.mediaKind) return null;
  const url = (await commentMediaLink(comment.id))
    ?? `/api/v1/confessions/${encodeURIComponent(comment.confessionId)}/comments/${encodeURIComponent(comment.id)}/media`;
  return {
    kind: comment.mediaKind,
    mime: comment.mediaMime ?? null,
    seconds: comment.mediaSeconds ?? null,
    url,
  };
}

export const staffRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (req, reply) => {
    if (!(await activeAdmin(req, reply))) return reply;
  });

  app.get('/confessions/cleanup/preview', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const parsed = parseCleanupFilters(req.query);
    if (typeof parsed === 'string') return reply.status(400).send(errorShape('validation_error', parsed));
    const where = cleanupWhere(parsed);
    const [count, items, categories] = await Promise.all([
      prisma.confession.count({ where }),
      prisma.confession.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          confessionNumber: true,
          status: true,
          content: true,
          createdAt: true,
          category: { select: { nameEn: true, nameAm: true } },
        },
      }),
      prisma.category.findMany({
        orderBy: { sortOrder: 'asc' },
        select: { slug: true, nameEn: true, nameAm: true },
      }),
    ]);
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: 'preview_confession_cleanup', entity: 'confession', entityId: null },
    });
    return { count, items, categories };
  });

  app.post('/confessions/cleanup/remove', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const parsed = parseCleanupFilters(body.filters);
    if (typeof parsed === 'string') return reply.status(400).send(errorShape('validation_error', parsed));
    const expectedCount = body.expectedCount;
    if (!Number.isSafeInteger(expectedCount) || (expectedCount as number) < 1) {
      return reply.status(400).send(errorShape('validation_error', 'Preview the matching confessions before removing them.'));
    }
    if (body.confirmation !== `REMOVE ${expectedCount}`) {
      return reply.status(400).send(errorShape('confirmation_required', `Type REMOVE ${expectedCount} to confirm this action.`));
    }

    try {
      const removed = await prisma.$transaction(async (tx) => {
        const matching = await tx.confession.findMany({
          where: cleanupWhere(parsed),
          select: { id: true },
        });
        if (matching.length !== expectedCount) throw new Error('cleanup_preview_changed');
        const ids = matching.map((item) => item.id);
        const result = await tx.confession.updateMany({
          where: { id: { in: ids }, status: { not: 'removed' } },
          data: { status: 'removed' },
        });
        if (result.count !== expectedCount) throw new Error('cleanup_preview_changed');

        const resolvedAt = new Date();
        await tx.report.updateMany({
          where: { confessionId: { in: ids }, status: { in: ['open', 'reviewing'] } },
          data: { status: 'resolved', resolvedAt },
        });
        await tx.moderationAction.createMany({
          data: ids.map((confessionId) => ({
            confessionId,
            adminId: actor.id,
            action: 'remove',
            note: 'Bulk removed from admin cleanup.',
          })),
        });
        await tx.auditLog.createMany({
          data: ids.map((entityId) => ({
            adminId: actor.id,
            action: 'bulk_remove_confession',
            entity: 'confession',
            entityId,
          })),
        });
        return result.count;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return { ok: true, removed };
    } catch (error) {
      if (error instanceof Error && error.message === 'cleanup_preview_changed') {
        return reply.status(409).send(errorShape('preview_stale', 'The matching confessions changed. Preview the filters again before removing.'));
      }
      throw error;
    }
  });

  app.get('/confessions/:id/comments', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const confession = await prisma.confession.findUnique({ where: { id }, select: { id: true } });
    if (!confession) return reply.status(404).send(errorShape('not_found', 'Confession not found.'));

    const comments = await prisma.comment.findMany({
      where: { confessionId: id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: {
        id: true,
        content: true,
        status: true,
        createdAt: true,
        asConfessor: true,
        mediaKind: true,
        mediaMime: true,
        mediaSeconds: true,
        author: { select: commenterSelect },
        replyTo: { select: replyToSelect },
      },
    });
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: 'view_confession_comments', entity: 'confession', entityId: id },
    });
    return {
      items: await Promise.all(comments.map(async ({ author, replyTo, asConfessor, mediaKind, mediaMime, mediaSeconds, ...comment }) => ({
        ...comment,
        asConfessor: asConfessor ?? false,
        media: await staffCommentMedia({ id: comment.id, confessionId: id, mediaKind, mediaMime, mediaSeconds }),
        commenter: commenterView(author),
        replyTo: replyContext(replyTo),
      }))),
    };
  });

  // Every reply in the app, newest first, so admins can spot someone who bothers many writers.
  app.get('/comments', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const query = (req.query ?? {}) as { status?: string; userId?: string; page?: string; search?: string };
    const status = (query.status ?? 'published') as ReplyStatus;
    const userId = query.userId?.trim() || null;
    const search = query.search?.trim() ?? '';
    const page = Number(query.page ?? 1);
    if (!REPLY_STATUSES.includes(status)) {
      return reply.status(400).send(errorShape('validation_error', 'Choose visible, removed, or all replies.'));
    }
    if (!Number.isInteger(page) || page < 1 || page > 1000000) {
      return reply.status(400).send(errorShape('validation_error', 'Page must be between 1 and 1,000,000.'));
    }
    if (userId !== null && !UUID.test(userId)) {
      return reply.status(400).send(errorShape('validation_error', 'That user id is not valid.'));
    }
    if (search.length > 64) {
      return reply.status(400).send(errorShape('validation_error', 'Search text must be 64 characters or fewer.'));
    }

    const ownerIds = actor.role !== 'super_admin' ? botOwnerBigInts() : [];
    const nonOwnerAuthor: Prisma.UserWhereInput | null = ownerIds.length > 0 ? { telegramId: { notIn: ownerIds } } : null;

    if (userId && nonOwnerAuthor) {
      const targetUser = await prisma.user.findUnique({ where: { id: userId }, select: { telegramId: true } });
      if (targetUser && isBotOwnerTelegramId(targetUser.telegramId)) {
        return { items: [], total: 0, page, pageSize: PAGE_SIZE };
      }
    }

    const searchWhere: Prisma.CommentWhereInput = !search
      ? {}
      : (() => {
          const text = search.replace(/^@/, '');
          const identityGuard = (field: Prisma.UserWhereInput): Prisma.CommentWhereInput => ({
            author: nonOwnerAuthor ? { AND: [field, nonOwnerAuthor] } : field,
          });
          const or: Prisma.CommentWhereInput[] = [
            { content: { contains: search, mode: 'insensitive' } },
            { confession: { content: { contains: search, mode: 'insensitive' } } },
            { author: { alias: { contains: text, mode: 'insensitive' } } },
            identityGuard({ telegramUsername: { contains: text, mode: 'insensitive' } }),
            identityGuard({ telegramFirstName: { contains: text, mode: 'insensitive' } }),
            identityGuard({ telegramLastName: { contains: text, mode: 'insensitive' } }),
          ];
          const numMatch = /^#?(\d{1,9})$/.exec(search);
          if (numMatch) {
            const num = Number(numMatch[1]);
            if (Number.isSafeInteger(num) && num > 0) {
              or.push({ confession: { confessionNumber: num } });
            }
          }
          if (/^\d{1,19}$/.test(search) && BigInt(search) >= 1n && BigInt(search) <= 9223372036854775807n) {
            or.push(identityGuard({ telegramId: BigInt(search) }));
          }
          return { OR: or };
        })();

    const where: Prisma.CommentWhereInput = {
      // "Visible" means what students can see: a reply under a removed comment is hidden with it.
      ...(status === 'all' ? {} : status === 'published' ? VISIBLE_COMMENT : { status }),
      ...(userId ? { authorId: userId } : {}),
      ...searchWhere,
    };
    const [total, comments] = await Promise.all([
      prisma.comment.count({ where }),
      prisma.comment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          confessionId: true,
          content: true,
          status: true,
          createdAt: true,
          asConfessor: true,
          mediaKind: true,
          mediaMime: true,
          mediaSeconds: true,
          author: { select: commenterSelect },
          replyTo: { select: replyToSelect },
          confession: {
            select: {
              id: true,
              confessionNumber: true,
              status: true,
              content: true,
              createdAt: true,
              category: { select: { nameEn: true, nameAm: true } },
            },
          },
        },
      }),
    ]);
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: 'view_comments', entity: 'comment', entityId: userId },
    });
    return {
      items: await Promise.all(comments.map(async ({ author, confession, replyTo, asConfessor, confessionId, mediaKind, mediaMime, mediaSeconds, ...comment }) => ({
        ...comment,
        asConfessor: asConfessor ?? false,
        media: await staffCommentMedia({ id: comment.id, confessionId, mediaKind, mediaMime, mediaSeconds }),
        commenter: commenterView(author),
        replyTo: replyContext(replyTo),
        // The whole post, so an admin can judge the reply in context.
        confession: {
          id: confession.id,
          number: confession.confessionNumber,
          status: confession.status,
          content: confession.content,
          createdAt: confession.createdAt,
          category: confession.category,
        },
      }))),
      total,
      page,
      pageSize: PAGE_SIZE,
    };
  });

  app.post('/confessions/:id/remove', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const confession = await prisma.confession.findUnique({ where: { id }, select: { id: true, status: true } });

    if (!confession) return reply.status(404).send(errorShape('not_found', 'Confession not found.'));
    if (confession.status === 'removed') {
      return reply.status(409).send(errorShape('already_removed', 'This confession has already been removed.'));
    }

    await prisma.$transaction(async (tx) => {
      await tx.confession.update({ where: { id }, data: { status: 'removed' } });
      await tx.report.updateMany({
        where: { confessionId: id, status: 'open' },
        data: { status: 'resolved', resolvedAt: new Date() },
      });
      await tx.moderationAction.create({
        data: { confessionId: id, adminId: actor.id, action: 'remove' },
      });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'remove_confession', entity: 'confession', entityId: id },
      });
    });
    return { ok: true, id, status: 'removed' };
  });

  app.put('/confessions/:id/reaction-boost', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const kinds = ['like', 'love', 'dislike', 'haha', 'sad', 'cry', 'vomit', 'middle', 'angry', 'wow', 'clap', 'fire'];
    if (typeof body.kind !== 'string' || !kinds.includes(body.kind)) {
      return reply.status(400).send(errorShape('validation_error', 'Choose a valid reaction.'));
    }
    if (typeof body.count !== 'number' || !Number.isSafeInteger(body.count) || body.count < 0 || body.count > 999999) {
      return reply.status(400).send(errorShape('validation_error', 'Reaction count must be from 0 to 999999.'));
    }
    const confession = await prisma.confession.findUnique({ where: { id }, select: { id: true } });
    if (!confession) return reply.status(404).send(errorShape('not_found', 'Confession not found.'));
    await prisma.reaction.upsert({
      where: { confessionId_telegramId_kind: { confessionId: id, telegramId: 0n, kind: body.kind } },
      update: { count: body.count },
      create: { confessionId: id, telegramId: 0n, kind: body.kind, count: body.count },
    });
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: 'set_reaction_boost', entity: 'confession', entityId: id },
    });
    return { ok: true, kind: body.kind, count: body.count };
  });

  app.post('/comments/:id/remove', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const comment = await prisma.comment.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!comment) return reply.status(404).send(errorShape('not_found', 'Reply not found.'));
    if (comment.status === 'removed') {
      return reply.status(409).send(errorShape('already_removed', 'This reply has already been removed.'));
    }

    await prisma.$transaction(async (tx) => {
      await tx.comment.update({ where: { id }, data: { status: 'removed' } });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'remove_comment', entity: 'comment', entityId: id },
      });
    });
    await removeCommentMedia(id).catch(() => undefined);
    return { ok: true, id, status: 'removed' };
  });

  app.get('/comments/:id/media', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    return sendCommentMedia(id, req, reply);
  });

  app.get('/users', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const ownerIds = actor.role !== 'super_admin' ? botOwnerBigInts() : [];
    const ownerFilter: Prisma.UserWhereInput | null = ownerIds.length > 0 ? { telegramId: { notIn: ownerIds } } : null;
    const query = (req.query ?? {}) as { search?: string; status?: string; kind?: string; page?: string };
    const search = query.search?.trim() ?? '';
    const status = query.status ?? 'all';
    const kind = (query.kind ?? 'all') as Kind;
    const pageValue = Number(query.page ?? 1);
    if (!['all', 'active', 'banned'].includes(status)) {
      return reply.status(400).send(errorShape('validation_error', 'Choose all, active, or banned users.'));
    }
    if (!KINDS.includes(kind)) {
      return reply.status(400).send(errorShape('validation_error', 'Choose all accounts, Telegram accounts, or web visitors.'));
    }
    if (!Number.isInteger(pageValue) || pageValue < 1 || pageValue > 1000000) {
      return reply.status(400).send(errorShape('validation_error', 'Page must be between 1 and 1,000,000.'));
    }
    if (search.length > 64) {
      return reply.status(400).send(errorShape('validation_error', 'Search with a Telegram ID, @username or name.'));
    }
    const numeric = /^\d{1,19}$/.test(search) && BigInt(search) >= 1n && BigInt(search) <= 9223372036854775807n;
    const text = search.replace(/^@/, '');

    const statusWhere: Prisma.UserWhereInput = status === 'all' ? {} : { isBanned: status === 'banned' };
    // A Telegram ID finds that one account, whichever kind is selected. Other text
    // matches the @username or name Telegram signed, so it only finds Telegram accounts.
    const baseWhere: Prisma.UserWhereInput = !search
      ? { ...kindFilter(kind), ...statusWhere }
      : numeric
        ? { telegramId: BigInt(search), ...statusWhere }
        : {
            ...kindFilter('telegram'),
            ...statusWhere,
            OR: [
              { telegramUsername: { contains: text, mode: 'insensitive' } },
              { telegramFirstName: { contains: text, mode: 'insensitive' } },
              { telegramLastName: { contains: text, mode: 'insensitive' } },
            ],
          };
    const where: Prisma.UserWhereInput = ownerFilter ? { AND: [baseWhere, ownerFilter] } : baseWhere;
    const telegramCountWhere: Prisma.UserWhereInput = ownerFilter
      ? { AND: [{ ...kindFilter('telegram'), ...statusWhere }, ownerFilter] }
      : { ...kindFilter('telegram'), ...statusWhere };
    const [total, users, telegram, web] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (pageValue - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          telegramId: true,
          telegramUsername: true,
          telegramFirstName: true,
          telegramLastName: true,
          language: true,
          isBanned: true,
          createdAt: true,
          confessions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { createdAt: true },
          },
        },
      }),
      prisma.user.count({ where: telegramCountWhere }),
      prisma.user.count({ where: { ...kindFilter('web'), ...statusWhere } }),
    ]);
    const userIds = users.map((user) => user.id);
    const [tallies, reactions] = await Promise.all([postTallies(userIds), reactionsReceived(userIds)]);

    return {
      items: users.map((user) => {
        const verified = user.telegramId > 0n;
        return {
          id: user.id,
          kind: verified ? 'telegram' : 'web',
          // A web visitor's number is only a hash of their browser's device ID.
          telegramId: verified ? String(user.telegramId) : null,
          // What Telegram last signed about the account; null until they use the Mini App or an admin looks them up.
          username: verified ? user.telegramUsername : null,
          name: verified ? [user.telegramFirstName, user.telegramLastName].filter(Boolean).join(' ') || null : null,
          language: user.language,
          isBanned: user.isBanned,
          createdAt: user.createdAt,
          lastSubmitAt: user.confessions[0]?.createdAt ?? null,
          posts: tallies.get(user.id) ?? emptyTally(),
          reactions: reactions.get(user.id)?.total ?? 0,
        };
      }),
      total,
      page: pageValue,
      pageSize: PAGE_SIZE,
      counts: { telegram, web },
    };
  });

  // Shows an admin who is behind a Telegram account. Each lookup is audit-logged,
  // even when Telegram cannot describe the account.
  app.post('/users/:id/telegram', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, telegramId: true } });
    if (!user || (isBotOwnerTelegramId(user.telegramId) && actor.role !== 'super_admin')) {
      return reply.status(404).send(errorShape('not_found', 'User not found.'));
    }
    if (user.telegramId <= 0n) {
      return reply
        .status(409)
        .send(errorShape('web_visitor', 'This is a web visitor, not a Telegram account, so there is no Telegram profile to show.'));
    }
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: 'view_telegram_account', entity: 'user', entityId: user.id },
    });
    const account = await lookupTelegramAccount(user.telegramId);
    if (account.reachable) {
      // Keeps the list current for people who only use the bot. The bio and photo are not kept.
      await prisma.user.update({
        where: { id: user.id },
        data: {
          telegramUsername: account.username,
          telegramFirstName: account.firstName || null,
          telegramLastName: account.lastName,
        },
      });
    }
    return account;
  });

  // Sends one person a message from the team through the bot. Admins only; each
  // delivered message is audit-logged (the text itself is not kept).
  app.post('/users/:id/message', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { text?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > STAFF_MESSAGE_MAX) {
      return reply
        .status(400)
        .send(errorShape('validation_error', `Write a message of 1 to ${STAFF_MESSAGE_MAX} characters.`));
    }
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, telegramId: true, language: true } });
    if (!user || (isBotOwnerTelegramId(user.telegramId) && actor.role !== 'super_admin')) {
      return reply.status(404).send(errorShape('not_found', 'User not found.'));
    }
    if (user.telegramId <= 0n) {
      return reply
        .status(409)
        .send(errorShape('web_visitor', 'This is a web visitor, so the bot has no Telegram chat to send to.'));
    }
    const result = await sendStaffMessage(user.telegramId, text, user.language);
    if (result.delivered) {
      await prisma.auditLog.create({
        data: { adminId: actor.id, action: 'message_user', entity: 'user', entityId: user.id },
      });
    }
    return result;
  });

  // Bans or unbans whoever sent a confession, without telling the admin who that is.
  app.post('/confessions/:id/sender-ban', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { banned?: unknown };
    if (typeof body.banned !== 'boolean') {
      return reply.status(400).send(errorShape('validation_error', 'Choose whether the sender should be banned.'));
    }
    const banned = body.banned;
    const confession = await prisma.confession.findUnique({
      where: { id },
      select: { authorId: true, author: { select: { telegramId: true } } },
    });
    if (!confession) return reply.status(404).send(errorShape('not_found', 'That confession no longer exists.'));
    const authorId = confession.authorId;
    if (!authorId || isBotOwnerTelegramId(confession.author?.telegramId)) {
      return reply.status(409).send(errorShape('no_sender', 'This confession has no sender account on record.'));
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: authorId }, data: { isBanned: banned } });
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: banned ? 'ban_sender' : 'unban_sender',
          entity: 'confession',
          entityId: id,
        },
      });
    });
    return { ok: true, id, banned };
  });

  app.post('/users/:id/ban', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { banned?: unknown };
    if (typeof body.banned !== 'boolean') {
      return reply.status(400).send(errorShape('validation_error', 'Choose whether the user should be banned.'));
    }
    const banned = body.banned;
    const actor = await activeAdmin(req, reply, false, true);
    // activeAdmin has already answered with 401 or 403.
    if (!actor) return reply;

    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, telegramId: true } });
    if (!user) return reply.status(404).send(errorShape('not_found', 'User not found.'));
    if (isBotOwnerTelegramId(user.telegramId)) {
      return actor.role === 'super_admin'
        ? reply.status(403).send(errorShape('protected_account', 'That account cannot be banned.'))
        : reply.status(404).send(errorShape('not_found', 'User not found.'));
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { isBanned: banned } });
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: banned ? 'ban_user' : 'unban_user',
          entity: 'user',
          entityId: id,
        },
      });
    });
    return { ok: true, id, isBanned: banned };
  });

  app.get('/bot-menu', async (req, reply) => {
    if (!(await activeAdmin(req, reply, false, true))) return reply;
    const rows = await prisma.$queryRaw<Array<{ config: unknown }>>`
      SELECT config FROM bot_menu_settings WHERE id = 'main' LIMIT 1
    `;
    return rows[0]?.config ?? DEFAULT_BOT_MENU_CONFIG;
  });

  app.put('/bot-menu', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const result = validateBotMenuConfig(req.body);
    if (!result.ok) {
      return reply.status(400).send(errorShape('validation_error', result.message));
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO bot_menu_settings (id, config, updated_at)
        VALUES ('main', ${JSON.stringify(result.config)}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE
        SET config = EXCLUDED.config, updated_at = NOW()
      `;
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: 'update_bot_menu',
          entity: 'bot_menu',
          entityId: 'main',
        },
      });
    });
    return { ok: true, config: result.config };
  });

  // Auto-post: every moderator sees whether new confessions skip the queue; only admins change it.
  app.get('/publishing', async (req, reply) => {
    if (!(await activeAdmin(req, reply))) return reply;
    return { autoPublish: await readAutoPublish() };
  });

  app.put('/publishing', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const autoPublish = (req.body as { autoPublish?: unknown } | null)?.autoPublish;
    if (typeof autoPublish !== 'boolean') {
      return reply.status(400).send(errorShape('validation_error', 'Choose on or off.'));
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO bot_menu_settings (id, config, updated_at)
        VALUES (${PUBLISHING_SETTING_ID}, ${JSON.stringify({ autoPublish })}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE
        SET config = EXCLUDED.config, updated_at = NOW()
      `;
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: autoPublish ? 'auto_publish_on' : 'auto_publish_off',
          entity: 'publishing',
          entityId: PUBLISHING_SETTING_ID,
        },
      });
    });
    return { ok: true, autoPublish };
  });

  app.get('/community-stats', async (req, reply) => {
    if (!(await activeAdmin(req, reply, false, true))) return reply;
    const record = await readCommunityStatsRecord();
    const realCount = await prisma.user.count({ where: { telegramId: { gt: 0n } } }).catch(() => 0);
    return {
      enabled: record.stats.enabled,
      count: record.configured ? record.stats.count : realCount,
      hourlyIncrease: record.stats.hourlyIncrease,
      realCount,
    };
  });

  app.put('/community-stats', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const enabled = body.enabled;
    const count = body.count;
    const hourlyIncrease = body.hourlyIncrease === undefined ? 0 : body.hourlyIncrease;
    if (typeof enabled !== 'boolean') {
      return reply.status(400).send(errorShape('validation_error', 'Choose enabled or disabled.'));
    }
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > 999_999_999) {
      return reply.status(400).send(errorShape('validation_error', 'Member count must be a whole number from 0 to 999999999.'));
    }
    if (typeof hourlyIncrease !== 'number' || !Number.isSafeInteger(hourlyIncrease) || hourlyIncrease < 0 || hourlyIncrease > 8) {
      return reply.status(400).send(errorShape('validation_error', 'Hourly increase must be from 0 to 8.'));
    }
    const stats: CommunityStats = { enabled, count, hourlyIncrease };
    await prisma.$transaction(async (tx) => {
      await writeCommunityStats(tx, stats);
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: 'update_community_stats',
          entity: 'community_stats',
          entityId: COMMUNITY_STATS_SETTING_ID,
        },
      });
    });
    const realCount = await prisma.user.count({ where: { telegramId: { gt: 0n } } }).catch(() => 0);
    return { ok: true, ...stats, realCount };
  });

  app.get('/home-hero', async (req, reply) => {
    if (!(await activeAdmin(req, reply, false, true))) return reply;
    return await readHomeHero();
  });

  app.put('/home-hero', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const config = body.config ?? body;
    if (!config || typeof config !== 'object') {
      return reply.status(400).send(errorShape('validation_error', 'Choose a valid hero configuration.'));
    }
    await prisma.$transaction(async (tx) => {
      await writeHomeHero(tx, config);
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'update_home_hero', entity: 'home_hero', entityId: HOME_HERO_SETTING_ID },
      });
    });
    return { ok: true, config };
  });

  app.get('/admins', async (req, reply) => {
    const actor = await activeAdmin(req, reply, true);
    if (!actor) return reply;
    return prisma.admin.findMany({
      orderBy: [{ role: 'desc' }, { createdAt: 'asc' }],
      select: { id: true, username: true, role: true, isActive: true, createdAt: true },
    });
  });

  app.get('/activity', async (req, reply) => {
    const actor = await activeAdmin(req, reply, true);
    if (!actor) return reply;
    return prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        action: true,
        entity: true,
        entityId: true,
        createdAt: true,
        admin: { select: { username: true } },
      },
    });
  });

  app.post('/admins', async (req, reply) => {
    const actor = await activeAdmin(req, reply, true);
    if (!actor) return reply;
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown; role?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const role = body.role;
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      return reply.status(400).send(errorShape('validation_error', 'Username must be 3–32 letters, numbers, dots, underscores or hyphens.'));
    }
    if (password.length < 8 || password.length > 128) {
      return reply.status(400).send(errorShape('validation_error', 'Password must be 8–128 characters.'));
    }
    if (role !== 'moderator' && role !== 'admin') {
      return reply.status(400).send(errorShape('validation_error', 'Choose moderator or admin; super admins cannot be created here.'));
    }
    if (await prisma.admin.findUnique({ where: { username }, select: { id: true } })) {
      return reply.status(409).send(errorShape('already_exists', 'That username is already in use.'));
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const admin = await prisma.$transaction(async (tx) => {
      const created = await tx.admin.create({
        data: {
          username,
          passwordHash,
          role: role === 'admin' ? UserRole.admin : UserRole.moderator,
        },
        select: { id: true, username: true, role: true, isActive: true, createdAt: true },
      });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'create_admin', entity: 'admin', entityId: created.id },
      });
      return created;
    });
    return reply.status(201).send(admin);
  });

  app.patch('/admins/:id', async (req, reply) => {
    const actor = await activeAdmin(req, reply, true);
    if (!actor) return reply;
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { isActive?: unknown; role?: unknown; password?: unknown };
    const hasActive = typeof body.isActive === 'boolean';
    const hasRole = body.role === 'moderator' || body.role === 'admin';
    const hasPassword = typeof body.password === 'string';
    if (
      (!hasActive && body.isActive !== undefined)
      || (!hasRole && body.role !== undefined)
      || (!hasPassword && body.password !== undefined)
      || (!hasActive && !hasRole && !hasPassword)
    ) {
      return reply.status(400).send(errorShape('validation_error', 'Provide a valid active status, role, or password.'));
    }
    if (hasPassword && ((body.password as string).length < 8 || (body.password as string).length > 128)) {
      return reply.status(400).send(errorShape('validation_error', 'Password must be 8–128 characters.'));
    }

    const existing = await prisma.admin.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true },
    });
    if (!existing) return reply.status(404).send(errorShape('not_found', 'Admin account not found.'));
    if (existing.role === 'super_admin' || existing.id === actor.id) {
      return reply.status(403).send(errorShape('protected_account', 'The super admin account cannot be changed here.'));
    }

    const passwordHash = hasPassword ? await bcrypt.hash(body.password as string, 12) : undefined;
    const updateData = {
      ...(hasActive ? { isActive: body.isActive === true } : {}),
      ...(hasRole ? { role: body.role === 'admin' ? UserRole.admin : UserRole.moderator } : {}),
      ...(passwordHash ? { passwordHash } : {}),
    };
    const admin = await prisma.$transaction(async (tx) => {
      const updated = await tx.admin.update({
        where: { id },
        data: updateData,
        select: { id: true, username: true, role: true, isActive: true, createdAt: true },
      });
      const action = hasPassword
        ? 'reset_admin_password'
        : hasActive
          ? (body.isActive ? 'activate_admin' : 'deactivate_admin')
          : 'change_admin_role';
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action,
          entity: 'admin',
          entityId: id,
        },
      });
      return updated;
    });
    return admin;
  });

  const INVITE_TTL_MS = 24 * 60 * 60 * 1000;

  function botUsername(): string {
    return (env.TELEGRAM_BOT_USERNAME || 'dbusecretbot').trim().replace(/^@+/, '');
  }

  function rootBotIds(): string[] {
    return Array.isArray(env.ADMIN_TELEGRAM_IDS) ? env.ADMIN_TELEGRAM_IDS : [];
  }

  app.get('/bot-admins', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const config = await readBotAdminsConfig();
    const visibleAdmins = actor.role === 'super_admin'
      ? config.admins
      : config.admins.filter((item) => !isBotOwnerTelegramId(item.telegramId));
    return {
      // Bot owner Telegram IDs remain hidden from the console and API responses.
      rootIds: [],
      admins: visibleAdmins,
      botUsername: botUsername(),
    };
  });

  app.post('/bot-admins', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const body = (req.body ?? {}) as {
      identifier?: unknown;
      telegramId?: unknown;
      label?: unknown;
      username?: unknown;
      role?: unknown;
      alerts?: unknown;
      sendWelcome?: unknown;
    };

    const rawIdentifier = typeof body.identifier === 'string' && body.identifier.trim()
      ? body.identifier.trim()
      : typeof body.telegramId === 'string' || typeof body.telegramId === 'number'
        ? String(body.telegramId).trim()
        : '';
    if (!rawIdentifier) {
      return reply.status(400).send(errorShape('validation_error', 'Enter a Telegram ID or @username.'));
    }

    let resolvedId = normalizeTelegramId(rawIdentifier);
    let resolvedUsername = normalizeTelegramUsername(body.username);
    let resolvedLabel = typeof body.label === 'string' ? body.label.trim() : '';

    if (!resolvedId) {
      const uname = normalizeTelegramUsername(rawIdentifier);
      if (!uname) {
        return reply.status(400).send(errorShape('validation_error', 'Enter a valid numeric Telegram ID or @username.'));
      }
      const user = await prisma.user.findFirst({
        where: { telegramId: { gt: 0n }, telegramUsername: { equals: uname, mode: 'insensitive' } },
        select: { telegramId: true, telegramUsername: true, telegramFirstName: true, telegramLastName: true },
      });
      if (!user) {
        return reply.status(404).send(
          errorShape(
            'user_not_found',
            'No Telegram user with that @username was found in the bot yet. Use their numeric Telegram ID or send them an invite link.',
          ),
        );
      }
      resolvedId = String(user.telegramId);
      resolvedUsername = resolvedUsername ?? user.telegramUsername ?? uname;
      if (!resolvedLabel) {
        resolvedLabel = [user.telegramFirstName, user.telegramLastName].filter(Boolean).join(' ') || `@${resolvedUsername}`;
      }
    }

    const role: BotAdminRole = body.role === 'admin' ? 'admin' : body.role === 'moderator' || body.role === undefined ? 'moderator' : (null as never);
    if (role !== 'admin' && role !== 'moderator') {
      return reply.status(400).send(errorShape('validation_error', 'Choose admin or moderator for the bot role.'));
    }
    if (role === 'admin' && actor.role !== 'super_admin') {
      return reply.status(403).send(errorShape('forbidden', 'Only super admins can add full bot admins; you can add moderators.'));
    }

    if (rootBotIds().includes(resolvedId)) {
      return reply.status(409).send(errorShape('protected_account', 'That Telegram account cannot be managed here.'));
    }

    if (!resolvedLabel || !resolvedUsername) {
      const existingUser = await prisma.user.findUnique({
        where: { telegramId: BigInt(resolvedId) },
        select: { telegramUsername: true, telegramFirstName: true, telegramLastName: true },
      });
      if (existingUser) {
        resolvedUsername = resolvedUsername ?? existingUser.telegramUsername ?? null;
        if (!resolvedLabel) {
          resolvedLabel = [existingUser.telegramFirstName, existingUser.telegramLastName].filter(Boolean).join(' ')
            || (resolvedUsername ? `@${resolvedUsername}` : '');
        }
      }
    }

    if (!resolvedLabel || !resolvedUsername) {
      const lookup = await lookupTelegramAccount(BigInt(resolvedId)).catch(() => null);
      if (lookup?.reachable) {
        resolvedUsername = resolvedUsername ?? lookup.username ?? null;
        if (!resolvedLabel) {
          resolvedLabel = [lookup.firstName, lookup.lastName].filter(Boolean).join(' ')
            || (resolvedUsername ? `@${resolvedUsername}` : '');
        }
      }
    }

    const validated = validateBotAdminInput({
      telegramId: resolvedId,
      label: resolvedLabel,
      username: resolvedUsername,
      role,
      isActive: true,
      alerts: body.alerts,
    });
    if (!validated.ok) {
      return reply.status(400).send(errorShape('validation_error', validated.message));
    }

    const outcome = await withBotAdminsLock(async (tx, current) => {
      if (current.admins.some((item) => item.telegramId === validated.value.telegramId)) {
        return { error: 'already_exists' as const };
      }
      if (current.admins.length >= BOT_ADMIN_MAX) {
        return { error: 'limit_reached' as const };
      }
      const actorName = actor.role === 'super_admin' ? 'Bot System' : actor.username;
      const created: BotAdminRecord = {
        ...validated.value,
        addedBy: actorName,
        addedAt: new Date().toISOString(),
      };
      await writeBotAdminsConfig(tx, { admins: [...current.admins, created] });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'create_bot_admin', entity: 'bot_admin', entityId: created.telegramId },
      });
      return { created };
    });

    if ('error' in outcome) {
      if (outcome.error === 'already_exists') {
        return reply.status(409).send(errorShape('already_exists', 'That Telegram account is already a bot admin.'));
      }
      return reply.status(409).send(errorShape('limit_reached', `At most ${BOT_ADMIN_MAX} bot admins can be configured.`));
    }

    let welcomeDelivered = false;
    if (body.sendWelcome !== false) {
      const roleWord = outcome.created.role === 'admin' ? 'Bot Admin' : 'Bot Moderator';
      const byText = actor.role === 'super_admin' ? 'the Staff Console' : actor.username;
      const welcome = await sendStaffMessage(
        BigInt(outcome.created.telegramId),
        `You have been added as a ${roleWord} for DBU Secret by ${byText}. Open /admin in this chat to access the staff console and moderation alerts.`,
        'en',
      ).catch(() => ({ delivered: false as const }));
      welcomeDelivered = welcome.delivered;
    }

    return reply.status(201).send({ admin: outcome.created, welcomeDelivered });
  });

  app.patch('/bot-admins/:telegramId', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const rawId = (req.params as { telegramId: string }).telegramId;
    const telegramId = normalizeTelegramId(rawId);
    if (!telegramId) {
      return reply.status(400).send(errorShape('validation_error', 'Invalid Telegram ID.'));
    }
    if (rootBotIds().includes(telegramId)) {
      return reply.status(403).send(errorShape('protected_account', 'That Telegram account cannot be modified here.'));
    }

    const body = (req.body ?? {}) as {
      label?: unknown;
      role?: unknown;
      isActive?: unknown;
      alerts?: unknown;
    };
    const hasLabel = body.label !== undefined;
    const hasRole = body.role !== undefined;
    const hasActive = body.isActive !== undefined;
    const hasAlerts = body.alerts !== undefined;
    if (!hasLabel && !hasRole && !hasActive && !hasAlerts) {
      return reply.status(400).send(errorShape('validation_error', 'Provide at least one field to update.'));
    }
    if (hasRole && body.role !== 'admin' && body.role !== 'moderator') {
      return reply.status(400).send(errorShape('validation_error', 'Role must be admin or moderator.'));
    }
    if (hasActive && typeof body.isActive !== 'boolean') {
      return reply.status(400).send(errorShape('validation_error', 'Active status must be true or false.'));
    }
    if (hasLabel && (typeof body.label !== 'string' || !body.label.trim() || body.label.trim().length > 64)) {
      return reply.status(400).send(errorShape('validation_error', 'Display label must be 1–64 characters.'));
    }
    if (hasAlerts && (!body.alerts || typeof body.alerts !== 'object')) {
      return reply.status(400).send(errorShape('validation_error', 'Provide valid alert preferences.'));
    }
    if (body.role === 'admin' && actor.role !== 'super_admin') {
      return reply.status(403).send(errorShape('forbidden', 'Only super admins can promote a bot moderator to full admin.'));
    }

    const outcome = await withBotAdminsLock(async (tx, current) => {
      const idx = current.admins.findIndex((item) => item.telegramId === telegramId);
      if (idx === -1) return { error: 'not_found' as const };
      const existing = current.admins[idx]!;
      if (existing.role === 'admin' && actor.role !== 'super_admin') {
        return { error: 'forbidden' as const };
      }

      const rawAlerts = hasAlerts ? (body.alerts as Record<string, unknown>) : {};
      const nextAlerts: BotAdminAlerts = {
        confessions: typeof rawAlerts.confessions === 'boolean' ? rawAlerts.confessions : existing.alerts.confessions,
        reports: typeof rawAlerts.reports === 'boolean' ? rawAlerts.reports : existing.alerts.reports,
        commentMedia: typeof rawAlerts.commentMedia === 'boolean' ? rawAlerts.commentMedia : existing.alerts.commentMedia,
      };
      const updated: BotAdminRecord = {
        ...existing,
        label: hasLabel ? (body.label as string).trim() : existing.label,
        role: hasRole ? (body.role as BotAdminRole) : existing.role,
        isActive: hasActive ? (body.isActive as boolean) : existing.isActive,
        alerts: nextAlerts,
      };
      const nextAdmins = current.admins.map((item, i) => (i === idx ? updated : item));
      await writeBotAdminsConfig(tx, { admins: nextAdmins });
      const action = hasActive && updated.isActive !== existing.isActive
        ? (updated.isActive ? 'activate_bot_admin' : 'deactivate_bot_admin')
        : 'update_bot_admin';
      await tx.auditLog.create({
        data: { adminId: actor.id, action, entity: 'bot_admin', entityId: telegramId },
      });
      return { updated };
    });

    if ('error' in outcome) {
      if (outcome.error === 'not_found') return reply.status(404).send(errorShape('not_found', 'Bot admin not found.'));
      return reply.status(403).send(errorShape('forbidden', 'Only super admins can modify a full bot admin.'));
    }
    return outcome.updated;
  });

  app.delete('/bot-admins/:telegramId', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const rawId = (req.params as { telegramId: string }).telegramId;
    const telegramId = normalizeTelegramId(rawId);
    if (!telegramId) {
      return reply.status(400).send(errorShape('validation_error', 'Invalid Telegram ID.'));
    }
    if (rootBotIds().includes(telegramId)) {
      return reply.status(403).send(errorShape('protected_account', 'That Telegram account cannot be removed here.'));
    }

    const outcome = await withBotAdminsLock(async (tx, current) => {
      const existing = current.admins.find((item) => item.telegramId === telegramId);
      if (!existing) return { error: 'not_found' as const };
      if (existing.role === 'admin' && actor.role !== 'super_admin') {
        return { error: 'forbidden' as const };
      }
      const nextAdmins = current.admins.filter((item) => item.telegramId !== telegramId);
      await writeBotAdminsConfig(tx, { admins: nextAdmins });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'remove_bot_admin', entity: 'bot_admin', entityId: telegramId },
      });
      return { ok: true as const };
    });

    if ('error' in outcome) {
      if (outcome.error === 'not_found') return reply.status(404).send(errorShape('not_found', 'Bot admin not found.'));
      return reply.status(403).send(errorShape('forbidden', 'Only super admins can remove a full bot admin.'));
    }
    return { ok: true, telegramId };
  });

  app.post('/bot-admins/invite', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const body = (req.body ?? {}) as { role?: unknown; label?: unknown };
    const role: BotAdminRole = body.role === 'admin' ? 'admin' : body.role === 'moderator' || body.role === undefined ? 'moderator' : (null as never);
    if (role !== 'admin' && role !== 'moderator') {
      return reply.status(400).send(errorShape('validation_error', 'Role must be admin or moderator.'));
    }
    if (role === 'admin' && actor.role !== 'super_admin') {
      return reply.status(403).send(errorShape('forbidden', 'Only super admins can create full bot admin invite links.'));
    }
    const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 64) : null;
    const token = randomBytes(16).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

    const inviteCreator = actor.role === 'super_admin' ? 'Bot System' : actor.username;
    await prisma.$transaction(async (tx) => {
      await tx.botSession.upsert({
        where: { key: `session:admin-invite:${token}` },
        create: {
          key: `session:admin-invite:${token}`,
          data: {
            role,
            label,
            createdBy: inviteCreator,
            createdAt: new Date().toISOString(),
          },
          expiresAt,
        },
        update: {
          data: {
            role,
            label,
            createdBy: inviteCreator,
            createdAt: new Date().toISOString(),
          },
          expiresAt,
        },
      });
      await tx.auditLog.create({
        data: { adminId: actor.id, action: 'create_bot_admin_invite', entity: 'bot_admin', entityId: role },
      });
    });

    const link = `https://t.me/${botUsername()}?start=adm_${token}`;
    return reply.status(201).send({
      token,
      link,
      role,
      expiresAt: expiresAt.toISOString(),
    });
  });

  app.post('/bot-admins/:telegramId/test-alert', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const rawId = (req.params as { telegramId: string }).telegramId;
    const telegramId = normalizeTelegramId(rawId);
    if (!telegramId) {
      return reply.status(400).send(errorShape('validation_error', 'Invalid Telegram ID.'));
    }
    const config = await readBotAdminsConfig();
    const isRoot = rootBotIds().includes(telegramId);
    const existing = config.admins.find((item) => item.telegramId === telegramId);
    if (!existing && (!isRoot || actor.role !== 'super_admin')) {
      return reply.status(404).send(errorShape('not_found', 'Bot admin not found.'));
    }
    const senderLabel = actor.role === 'super_admin' ? 'Staff Console' : actor.username;
    const delivery = await sendStaffMessage(
      BigInt(telegramId),
      `Test alert from ${senderLabel}: your Telegram bot admin notifications are active. Tap /admin to open the Staff Console.`,
      'en',
    );
    return delivery;
  });
};
