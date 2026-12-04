import { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '@dbu/database';

export interface ActiveAdmin {
  id: string;
  username: string;
  role: string;
}

export async function activeAdmin(
  request: FastifyRequest,
  reply?: FastifyReply,
  superAdminOnly = false,
  adminOnly = false,
): Promise<ActiveAdmin | null> {
  try {
    await request.jwtVerify();
  } catch {
    if (reply) {
      reply.status(401).send({ error: { code: 'unauthorized', message: 'Sign in required', requestId: 'n/a' } });
    }
    return null;
  }

  const subject = (request.user as { sub?: unknown }).sub;
  const admin =
    typeof subject === 'string'
      ? await prisma.admin.findUnique({
          where: { id: subject },
          select: { id: true, username: true, role: true, isActive: true },
        })
      : null;
  if (!admin || !admin.isActive) {
    if (reply) {
      reply.status(401).send({ error: { code: 'unauthorized', message: 'Admin account is inactive', requestId: 'n/a' } });
    }
    return null;
  }
  if (superAdminOnly && admin.role !== 'super_admin') {
    if (reply) {
      reply.status(403).send({ error: { code: 'forbidden', message: 'Super admin access required', requestId: 'n/a' } });
    }
    return null;
  }
  if (adminOnly && admin.role !== 'admin' && admin.role !== 'super_admin') {
    if (reply) {
      reply.status(403).send({ error: { code: 'forbidden', message: 'Admin access required', requestId: 'n/a' } });
    }
    return null;
  }
  return { id: admin.id, username: admin.username, role: admin.role };
}
