import { FastifyPluginAsync } from 'fastify';
import { Prisma, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma, PUBLISHING_SETTING_ID, readAutoPublish } from '@dbu/database';
import { DEFAULT_BOT_MENU_CONFIG, validateBotMenuConfig } from '@dbu/shared';
import { activeAdmin } from '../staffAuth.js';
import { emptyTally, postTallies } from '../queueDetails.js';
import { reactionsReceived } from '../reactionStats.js';
import { lookupTelegramAccount, sendStaffMessage, STAFF_MESSAGE_MAX } from '../telegramAccount.js';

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

/** Who wrote a reply, as admins see it. Only Telegram-verified accounts get a name, @username and ID. */
function commenterView(author: CommenterRow | null) {
  if (!author) return null;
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

export const staffRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (req, reply) => {
    if (!(await activeAdmin(req, reply))) return reply;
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
        author: { select: commenterSelect },
        replyTo: { select: replyToSelect },
      },
    });
    await prisma.auditLog.create({
      data: { adminId: actor.id, action: 'view_confession_comments', entity: 'confession', entityId: id },
    });
    return {
      items: comments.map(({ author, replyTo, asConfessor, ...comment }) => ({
        ...comment,
        asConfessor: asConfessor ?? false,
        commenter: commenterView(author),
        replyTo: replyContext(replyTo),
      })),
    };
  });

  // Every reply in the app, newest first, so admins can spot someone who bothers many writers.
  app.get('/comments', async (req, reply) => {
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply;
    const query = (req.query ?? {}) as { status?: string; userId?: string; page?: string };
    const status = (query.status ?? 'published') as ReplyStatus;
    const userId = query.userId?.trim() || null;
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

    const where: Prisma.CommentWhereInput = {
      ...(status === 'all' ? {} : { status }),
      ...(userId ? { authorId: userId } : {}),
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
          content: true,
          status: true,
          createdAt: true,
          asConfessor: true,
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
      items: comments.map(({ author, confession, replyTo, asConfessor, ...comment }) => ({
        ...comment,
        asConfessor: asConfessor ?? false,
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
      })),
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
    return { ok: true, id, status: 'removed' };
  });

  app.get('/users', async (req, reply) => {
    if (!(await activeAdmin(req, reply, false, true))) return reply;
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
    const where: Prisma.UserWhereInput = !search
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
      prisma.user.count({ where: { ...kindFilter('telegram'), ...statusWhere } }),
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
    if (!user) return reply.status(404).send(errorShape('not_found', 'User not found.'));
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
    if (!user) return reply.status(404).send(errorShape('not_found', 'User not found.'));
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
    const confession = await prisma.confession.findUnique({ where: { id }, select: { authorId: true } });
    if (!confession) return reply.status(404).send(errorShape('not_found', 'That confession no longer exists.'));
    const authorId = confession.authorId;
    if (!authorId) {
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

    const user = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!user) return reply.status(404).send(errorShape('not_found', 'User not found.'));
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
    if (password.length < 12 || password.length > 128) {
      return reply.status(400).send(errorShape('validation_error', 'Password must be 12–128 characters.'));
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
    const body = (req.body ?? {}) as { isActive?: unknown; role?: unknown };
    const hasActive = typeof body.isActive === 'boolean';
    const hasRole = body.role === 'moderator' || body.role === 'admin';
    if ((!hasActive && body.isActive !== undefined) || (!hasRole && body.role !== undefined) || (!hasActive && !hasRole)) {
      return reply.status(400).send(errorShape('validation_error', 'Provide a valid active status or role.'));
    }

    const existing = await prisma.admin.findUnique({
      where: { id },
      select: { id: true, role: true, isActive: true },
    });
    if (!existing) return reply.status(404).send(errorShape('not_found', 'Admin account not found.'));
    if (existing.role === 'super_admin' || existing.id === actor.id) {
      return reply.status(403).send(errorShape('protected_account', 'The super admin account cannot be changed here.'));
    }

    const updateData = {
      ...(hasActive ? { isActive: body.isActive === true } : {}),
      ...(hasRole ? { role: body.role === 'admin' ? UserRole.admin : UserRole.moderator } : {}),
    };
    const admin = await prisma.$transaction(async (tx) => {
      const updated = await tx.admin.update({
        where: { id },
        data: updateData,
        select: { id: true, username: true, role: true, isActive: true, createdAt: true },
      });
      await tx.auditLog.create({
        data: {
          adminId: actor.id,
          action: hasActive ? (body.isActive ? 'activate_admin' : 'deactivate_admin') : 'change_admin_role',
          entity: 'admin',
          entityId: id,
        },
      });
      return updated;
    });
    return admin;
  });
};
