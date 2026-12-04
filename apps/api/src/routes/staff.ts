import { FastifyPluginAsync } from 'fastify';
import { UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '@dbu/database';
import { activeAdmin } from '../staffAuth.js';

const PAGE_SIZE = 25;

function errorShape(code: string, message: string) {
  return { error: { code, message, requestId: 'n/a' } };
}

export const staffRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (req, reply) => {
    if (!(await activeAdmin(req, reply))) return reply;
  });

  app.get('/users', async (req, reply) => {
    if (!(await activeAdmin(req, reply, false, true))) return reply;
    const query = (req.query ?? {}) as { search?: string; status?: string; page?: string };
    const search = query.search?.trim() ?? '';
    const status = query.status ?? 'all';
    const pageValue = Number(query.page ?? 1);
    if (!['all', 'active', 'banned'].includes(status)) {
      return reply.status(400).send(errorShape('validation_error', 'Choose all, active, or banned users.'));
    }
    if (!Number.isInteger(pageValue) || pageValue < 1 || pageValue > 1000000) {
      return reply.status(400).send(errorShape('validation_error', 'Page must be between 1 and 1,000,000.'));
    }
    if (search && (!/^\d{1,19}$/.test(search) || BigInt(search) < 1n || BigInt(search) > 9223372036854775807n)) {
      return reply.status(400).send(errorShape('validation_error', 'Search with a Telegram numeric ID.'));
    }

    const where = {
      telegramId: search ? BigInt(search) : { gt: 0n },
      ...(status === 'all' ? {} : { isBanned: status === 'banned' }),
    };
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (pageValue - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          telegramId: true,
          language: true,
          isBanned: true,
          createdAt: true,
          confessions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { createdAt: true },
          },
          _count: { select: { confessions: true } },
        },
      }),
    ]);

    return {
      items: users.map((user) => ({
        id: user.id,
        telegramId: String(user.telegramId),
        language: user.language,
        isBanned: user.isBanned,
        createdAt: user.createdAt,
        lastSubmitAt: user.confessions[0]?.createdAt ?? null,
        submissions: user._count.confessions,
      })),
      total,
      page: pageValue,
      pageSize: PAGE_SIZE,
    };
  });

  app.post('/users/:id/ban', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { banned?: unknown };
    if (typeof body.banned !== 'boolean') {
      return reply.status(400).send(errorShape('validation_error', 'Choose whether the user should be banned.'));
    }
    const banned = body.banned;
    const actor = await activeAdmin(req, reply, false, true);
    if (!actor) return reply.status(401).send(errorShape('unauthorized', 'Sign in required.'));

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
