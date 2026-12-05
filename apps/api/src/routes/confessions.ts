import { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { prisma, Prisma } from '@dbu/database';
import { commentSchema, reactionSchema, reportSchema, submitConfessionSchema, type ReactionKind } from '@dbu/validation';
import { telegramProfileData, verifyInitData, type TelegramIdentity } from '../telegramAuth.js';
import { env } from '../env.js';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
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
  type MediaInfo,
  type MediaMime,
} from '../media.js';
import { notifyAdminsNewReport, notifyAdminsNewSubmission, notifyComment, notifyReceived } from '../notify.js';
import { inBackground } from '../background.js';
import { activeAdmin } from '../staffAuth.js';
import { ensureUsername } from '../userAliases.js';

function isAdmin(req: FastifyRequest): Promise<boolean> {
  return activeAdmin(req).then(Boolean);
}

function identityFrom(req: { headers: Record<string, unknown> }): TelegramIdentity | null {
  const raw = req.headers['x-telegram-init-data'];
  if (typeof raw === 'string') {
    const telegram = verifyInitData(raw, env.TELEGRAM_BOT_TOKEN);
    if (telegram) return telegram;
  }
  const anonymous = req.headers['x-anonymous-id'];
  if (typeof anonymous === 'string' && anonymous.trim()) {
    const hash = createHash('sha256').update(anonymous.trim()).digest('hex').slice(0, 15);
    return { telegramId: -BigInt(`0x${hash}`), language: 'en', isTelegram: false };
  }
  return null;
}

type ReactionTotals = Record<ReactionKind, number>;

function emptyTotals(): ReactionTotals {
  return { like: 0, dislike: 0, haha: 0, sad: 0, cry: 0 };
}

/**
 * Reactions are stored one row per (confession, telegram id, kind), so a feed
 * page needs one grouped query instead of a join per card.
 */
async function reactionTotals(confessionIds: string[]): Promise<Map<string, ReactionTotals>> {
  const totals = new Map<string, ReactionTotals>();
  if (confessionIds.length === 0) return totals;

  const groups = await prisma.$queryRaw<Array<{ confessionId: string; kind: string; count: number }>>`
    SELECT confession_id AS "confessionId", kind, COUNT(*)::int AS count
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

  const groups = await prisma.$queryRaw<Array<{ confessionId: string; count: number }>>`
    SELECT confession_id AS "confessionId", COUNT(*)::int AS count
    FROM comments
    WHERE confession_id IN (${Prisma.join(confessionIds)}) AND status = 'published'
    GROUP BY confession_id
  `;

  for (const group of groups) counts.set(group.confessionId, group.count);
  return counts;
}

function errorShape(code: string, message: string) {
  return { error: { code, message, requestId: 'n/a' } };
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

export const confessionRoutes: FastifyPluginAsync = async (app) => {
  // Public feed for the Telegram Mini App: published confessions only,
  // unless a dashboard admin token is present.
  app.get('/', async (req, reply) => {
    const q = req.query as { page?: string; pageSize?: string; status?: string; category?: string };
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));
    const admin = await isAdmin(req);
    // The public feed is the same for every student, so the edge can serve it for a few seconds
    // without asking the database. Staff views (other statuses) are never cached.
    if (!admin) reply.header('cache-control', 'public, s-maxage=10, stale-while-revalidate=50');

    const where = {
      status: admin && q.status ? q.status as never : 'published' as never,
      ...(q.category ? { category: { slug: q.category } } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.confession.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          category: true,
          author: { select: { id: true, alias: true } },
        },
      }),
      prisma.confession.count({ where }),
    ]);

    const rows = items as Array<{
      id: string;
      author?: { id: string; alias: string | null } | null;
      [key: string]: unknown;
    }>;
    const ids = rows.map((item: { id: string }) => item.id);
    const [reactions, comments] = await Promise.all([reactionTotals(ids), commentCounts(ids)]);

    return {
      items: await Promise.all(rows.map(async (item) => {
        const { author, ...publicItem } = item;
        return {
          ...publicItem,
          authorAlias: author ? author.alias ?? await ensureUsername(author.id) : null,
          media: await mediaInfo(item.id),
          reactions: reactions.get(item.id) ?? emptyTotals(),
          comments: comments.get(item.id) ?? 0,
        };
      })),
      total,
      page,
      pageSize,
    };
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
    let uploaded: MediaInfo | null = null;
    if (upload) {
      const existing = await prisma.confession.findUnique({
        where: { id: upload.id },
        select: { id: true, status: true, createdAt: true, authorId: true },
      });
      if (existing) {
        if (existing.authorId !== user.id) {
          return reply.status(409).send(errorShape('upload_used', 'That attachment was already used. Attach the file again.'));
        }
        return reply.status(201).send({ id: existing.id, status: existing.status, createdAt: existing.createdAt });
      }
      try {
        uploaded = await claimUpload(upload.id);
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
    try {
      const confession = await prisma.confession.create({
        data: {
          id,
          content: parsed.data.content,
          language: parsed.data.language ?? identity.language,
          status: 'pending',
          authorId: user.id,
          categoryId: category?.id ?? null,
        },
        select: { id: true, status: true, createdAt: true },
      });
      if (identity.isTelegram) {
        inBackground(notifyReceived({ telegramId: user.telegramId, language: user.language }));
      }
      inBackground(notifyAdminsNewSubmission({
        confessionId: confession.id,
        category: category?.nameEn ?? null,
        content: parsed.data.content,
        hasMedia: Boolean(media || uploaded),
      }));
      return reply.status(201).send(confession);
    } catch (error) {
      // An inline file is removed with the failed confession. A direct upload is
      // kept so the same upload can be resent.
      if (media) await removeMedia(id);
      throw error;
    }
  });
  // Toggle one reaction of a given kind for the current Telegram user.
  app.post('/:id/reactions', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = reactionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', 'Pick like, dislike, haha, sad or cry.'));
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

    const open = await prisma.reaction.findMany({
      where: { confessionId: id, telegramId: identity.telegramId },
      select: { kind: true },
    });
    const hadThisKind = (open as Array<{ kind: string }>).some((row: { kind: string }) => row.kind === parsed.data.kind);
    const active = !hadThisKind;

    await prisma.$transaction(async (tx) => {
      // One reaction per person per confession: switching kinds replaces the old one.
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
    const confession = await prisma.confession.findUnique({ where: { id }, select: { status: true } });
    if (!confession) return reply.status(404).send(errorShape('not_found', 'That confession is not available.'));

    const items = await prisma.comment.findMany({
      where: { confessionId: id, status: 'published' },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: {
        id: true,
        content: true,
        createdAt: true,
        author: { select: { id: true, alias: true } },
      },
    });
    return {
      items: await Promise.all(items.map(async (item) => {
        const { author, ...publicItem } = item;
        return {
          ...publicItem,
          authorAlias: author ? author.alias ?? await ensureUsername(author.id) : null,
        };
      })),
    };
  });

  app.post('/:id/comments', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(errorShape('validation_error', parsed.error.issues[0]?.message ?? 'Invalid input'));
    }

    const identity = identityFrom(req as never);
    if (!identity) {
      return reply.status(401).send(errorShape('unauthorized', 'Reload the app and try commenting again.'));
    }

    const confession = await prisma.confession.findUnique({
      where: { id },
      select: {
        status: true,
        confessionNumber: true,
        author: { select: { id: true, telegramId: true, language: true } },
      },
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
    const authorAlias = await ensureUsername(user.id);

    const comment = await prisma.comment.create({
      data: { confessionId: id, authorId: user.id, content: parsed.data.content },
      select: { id: true, content: true, createdAt: true },
    });
    // The confessor hears about replies; the reply uses the author's public alias.
    if (identity.isTelegram && confession.author && confession.author.id !== user.id && confession.author.telegramId > 0n) {
      inBackground(notifyComment({
        telegramId: confession.author.telegramId,
        language: confession.author.language,
        number: confession.confessionNumber,
        body: parsed.data.content,
      }));
    }
    return reply.status(201).send({ ...comment, authorAlias });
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
    const report = await prisma.report.create({
      data: {
        confessionId: id,
        reporterId: user.id,
        reason: parsed.data.reason,
        details: parsed.data.details,
      },
      select: { id: true, status: true, createdAt: true },
    });
    inBackground(notifyAdminsNewReport({
      number: confession.confessionNumber,
      reason: parsed.data.reason,
      details: parsed.data.details ?? null,
    }));
    return reply.status(201).send(report);
  });
};
