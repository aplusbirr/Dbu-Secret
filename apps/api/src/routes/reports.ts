import { FastifyPluginAsync } from 'fastify';
import { prisma } from '@dbu/database';
import { activeAdmin } from '../staffAuth.js';

export const reportRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (req, reply) => {
    if (!(await activeAdmin(req, reply))) return reply;
  });

  app.get('/', async (req) => {
    const q = (req.query ?? {}) as { status?: string };
    const where =
      q.status === 'all'
        ? {}
        : q.status === 'resolved'
          ? { status: { in: ['resolved', 'dismissed'] as never } }
          : { status: 'open' as never };
    return prisma.report.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 80,
      include: {
        confession: {
          select: {
            id: true,
            confessionNumber: true,
            content: true,
            status: true,
            category: { select: { slug: true, nameEn: true, nameAm: true } },
          },
        },
      },
    });
  });
};
