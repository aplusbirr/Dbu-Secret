import { FastifyPluginAsync } from 'fastify';
import { nextConfessionNumber, prisma } from '@dbu/database';
import { mediaForStaff } from '../media.js';
import { describeQueue } from '../queueDetails.js';
import { broadcastToUsers, notifyNewConfessionToUsers, notifyPublished, notifyRejected, notifyRevision } from '../notify.js';
import { inBackground } from '../background.js';
import { activeAdmin } from '../staffAuth.js';
import { VISIBLE_COMMENT } from '../commentVisibility.js';

type Decision = 'publish' | 'reject' | 'revise';

const DECISIONS: Decision[] = ['publish', 'reject', 'revise'];

function errorShape(code: string, message: string) {
  return { error: { code, message, requestId: 'n/a' } };
}

function cleanNote(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const note = value.trim();
  return note.length > 0 ? note.slice(0, 500) : null;
}

export const moderationRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (req, reply) => {
    if (!(await activeAdmin(req, reply))) return reply;
  });

  app.get('/queue', async (req) => {
    // The hook above already checked the token; this only reads the role. Admins see who sent each post.
    const staff = await activeAdmin(req);
    const identify = staff?.role === 'admin' || staff?.role === 'super_admin';
    const items = await prisma.confession.findMany({
      where: { status: { in: ['pending', 'under_review', 'revision_requested'] } },
      orderBy: { createdAt: 'asc' },
      include: {
        category: true,
        _count: { select: { reports: { where: { status: 'open' } } } },
      },
    });
    return describeQueue(items, identify);
  });

  app.get('/history', async (req) => {
    const query = (req.query ?? {}) as { search?: string; status?: string };
    const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
    const statusFilter = query.status;
    const allowedStatuses = ['published', 'rejected', 'removed'] as const;
    const statuses = allowedStatuses.includes(statusFilter as (typeof allowedStatuses)[number])
      ? [statusFilter as (typeof allowedStatuses)[number]]
      : [...allowedStatuses];
    const numMatch = /^#?(\d{1,9})$/.exec(search);
    const num = numMatch ? Number(numMatch[1]) : null;
    const where = {
      status: { in: statuses },
      ...(search
        ? {
            OR: [
              { content: { contains: search, mode: 'insensitive' as const } },
              { rejectionReason: { contains: search, mode: 'insensitive' as const } },
              { moderatorNote: { contains: search, mode: 'insensitive' as const } },
              { category: { nameEn: { contains: search, mode: 'insensitive' as const } } },
              { category: { nameAm: { contains: search, mode: 'insensitive' as const } } },
              ...(num && Number.isSafeInteger(num) && num > 0 ? [{ confessionNumber: num }] : []),
            ],
          }
        : {}),
    };
    const items = await prisma.confession.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: search ? 80 : 40,
      // Admins open a confession's replies from History; the count says how many students can see.
      include: { category: true, _count: { select: { comments: { where: VISIBLE_COMMENT } } } },
    });
    return Promise.all(items.map(async (item) => ({
      ...item,
      media: await mediaForStaff(item.id),
    })));
  });

  app.get('/broadcast/audience', async (req, reply) => {
    if (!(await activeAdmin(req, reply, false, true))) return reply;
    const [all, en, am] = await Promise.all([
      prisma.user.count({ where: { telegramId: { gt: 0n } } }),
      prisma.user.count({ where: { telegramId: { gt: 0n }, language: { not: 'am' } } }),
      prisma.user.count({ where: { telegramId: { gt: 0n }, language: 'am' } }),
    ]);
    return { all, en, am };
  });

  app.post('/broadcast', async (req, reply) => {
    if (!(await activeAdmin(req, reply, false, true))) return reply;
    const body = (req.body ?? {}) as { title?: unknown; message?: unknown; audience?: unknown; cursor?: unknown };
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const audience = body.audience;

    if (!title || title.length > 100) {
      return reply.status(400).send(errorShape('validation_error', 'Title must be between 1 and 100 characters.'));
    }
    if (!message || message.length > 3900) {
      return reply.status(400).send(errorShape('validation_error', 'Message must be between 1 and 3900 characters.'));
    }
    if (audience !== 'all' && audience !== 'en' && audience !== 'am') {
      return reply.status(400).send(errorShape('validation_error', 'Choose all users, English, or Amharic.'));
    }
    const cursor = body.cursor === null || body.cursor === undefined ? null : body.cursor;
    if (cursor !== null && (typeof cursor !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor))) {
      return reply.status(400).send(errorShape('validation_error', 'Invalid broadcast cursor.'));
    }

    try {
      const result = await broadcastToUsers({ title, message, audience, cursor });
      return { ok: true, ...result };
    } catch (error) {
      req.log.error(error);
      return reply.status(503).send(errorShape('broadcast_unavailable', 'The Telegram broadcast could not be completed.'));
    }
  });

  app.post('/reports/:reportId/resolve', async (req, reply) => {
    const { reportId } = req.params as { reportId: string };
    const actor = await activeAdmin(req, reply);
    if (!actor) return reply;
    const body = (req.body ?? {}) as { action?: unknown };
    const action = body.action === 'remove' ? 'remove' : body.action === 'dismiss' ? 'dismiss' : null;
    if (!action) {
      return reply.status(400).send(errorShape('validation_error', 'Choose dismiss or remove.'));
    }
    const existing = await prisma.report.findUnique({
      where: { id: reportId },
      select: { id: true, confessionId: true },
    });
    if (!existing) {
      return reply.status(404).send(errorShape('not_found', 'Report not found.'));
    }
    await prisma.$transaction(async (tx) => {
      await tx.report.update({
        where: { id: reportId },
        data: { status: action === 'remove' ? 'resolved' : 'dismissed', resolvedAt: new Date() },
      });
      if (action === 'remove') {
        await tx.confession.update({
          where: { id: existing.confessionId },
          data: { status: 'removed' },
        });
        await tx.report.updateMany({
          where: { confessionId: existing.confessionId, status: 'open' },
          data: { status: 'resolved', resolvedAt: new Date() },
        });
      }
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: action === 'remove' ? 'remove_reported_confession' : 'dismiss_report',
          entity: 'report',
          entityId: reportId,
        },
      });
    });
    return { ok: true, id: reportId, action };
  });

  app.post('/:id/decision', async (req, reply) => {
    const { id } = req.params as { id: string };
    const actor = await activeAdmin(req, reply);
    if (!actor) return reply;
    const body = (req.body ?? {}) as { action?: unknown; reason?: unknown; note?: unknown };
    const action = body.action as Decision;
    if (!DECISIONS.includes(action)) {
      return reply.status(400).send(errorShape('validation_error', 'Choose publish, reject or revise.'));
    }

    const confession = await prisma.confession.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        confessionNumber: true,
        content: true,
        category: { select: { nameEn: true, nameAm: true } },
        author: { select: { telegramId: true, language: true } },
      },
    });
    if (!confession) return reply.status(404).send(errorShape('not_found', 'That confession no longer exists.'));
    if (confession.status === 'published' || confession.status === 'removed') {
      return reply.status(409).send(errorShape('already_handled', 'That confession was already handled.'));
    }

    const reason = cleanNote(body.reason);
    const note = cleanNote(body.note) ?? reason;

    let number = confession.confessionNumber;
    if (action === 'publish') {
      let publishedNumber = number;
      await prisma.$transaction(async (tx) => {
        const assignedNumber = publishedNumber ?? (await nextConfessionNumber(tx));
        publishedNumber = assignedNumber;
        await tx.confession.update({
          where: { id },
          data: { status: 'published', confessionNumber: assignedNumber, moderatorNote: note, rejectionReason: null },
        });
        await tx.moderationAction.create({
          data: { confessionId: id, adminId: actor.id, action: 'publish', note },
        });
        await tx.auditLog.create({
          data: { adminId: actor.id, action: 'publish_confession', entity: 'confession', entityId: id },
        });
      });
      if (publishedNumber === null) throw new Error('Published confession has no number.');
      number = publishedNumber;
      if (confession.author && confession.author.telegramId > 0n) {
        inBackground(notifyPublished({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number: publishedNumber,
        }));
      }
      inBackground(notifyNewConfessionToUsers({
        confessionId: id,
        number: publishedNumber,
        content: confession.content,
        categoryEn: confession.category?.nameEn ?? null,
        categoryAm: confession.category?.nameAm ?? null,
        authorTelegramId: confession.author?.telegramId ?? null,
      }));
    } else if (action === 'reject') {
      await prisma.$transaction(async (tx) => {
        await tx.confession.update({
          where: { id },
          data: { status: 'rejected', rejectionReason: reason, moderatorNote: note },
        });
        await tx.moderationAction.create({
          data: { confessionId: id, adminId: actor.id, action: 'reject', note: reason ?? note },
        });
        await tx.auditLog.create({
          data: { adminId: actor.id, action: 'reject_confession', entity: 'confession', entityId: id },
        });
      });
      if (confession.author && confession.author.telegramId > 0n) {
        inBackground(notifyRejected({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number,
          reason,
        }));
      }
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.confession.update({
          where: { id },
          data: { status: 'revision_requested', moderatorNote: note },
        });
        await tx.moderationAction.create({
          data: { confessionId: id, adminId: actor.id, action: 'request_revision', note },
        });
        await tx.auditLog.create({
          data: { adminId: actor.id, action: 'request_confession_revision', entity: 'confession', entityId: id },
        });
      });
      if (confession.author && confession.author.telegramId > 0n) {
        inBackground(notifyRevision({
          telegramId: confession.author.telegramId,
          language: confession.author.language,
          number,
          note,
        }));
      }
    }

    return { ok: true, id, action, status: action === 'publish' ? 'published' : action === 'reject' ? 'rejected' : 'revision_requested', number };
  });
};
