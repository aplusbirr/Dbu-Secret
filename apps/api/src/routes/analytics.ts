import { FastifyPluginAsync } from 'fastify';
import { prisma } from '@dbu/database';
import { activeAdmin } from '../staffAuth.js';

export const analyticsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (req, reply) => {
    if (!(await activeAdmin(req, reply))) return reply;
  });

  app.get('/summary', async () => {
    const now = new Date();
    const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const since7d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);

    const [users, confessions, published, pending, rejected, openReports, submissions24h, recentWeek, topicGroups, categories] =
      await Promise.all([
        prisma.user.count(),
        prisma.confession.count(),
        prisma.confession.count({ where: { status: 'published' } }),
        prisma.confession.count({ where: { status: { in: ['pending', 'under_review', 'revision_requested'] } } }),
        prisma.confession.count({ where: { status: 'rejected' } }),
        prisma.report.count({ where: { status: 'open' } }),
        prisma.confession.count({ where: { createdAt: { gte: since24h } } }),
        prisma.confession.findMany({
          where: { createdAt: { gte: since7d } },
          select: { createdAt: true, status: true },
        }),
        prisma.confession.groupBy({
          by: ['categoryId'],
          _count: { _all: true },
        }),
        prisma.category.findMany({
          select: { id: true, slug: true, nameEn: true, nameAm: true },
          orderBy: { sortOrder: 'asc' },
        }),
      ]);

    const daysEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const daysAm = ['እሑ', 'ሰኞ', 'ማክ', 'ረቡ', 'ሐሙ', 'ዓር', 'ቅዳ'];
    const buckets = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(since7d.getFullYear(), since7d.getMonth(), since7d.getDate() + i);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      return {
        key,
        day: daysEn[d.getDay()] ?? 'Day',
        dayAm: daysAm[d.getDay()] ?? 'ቀን',
        value: 0,
        approved: 0,
        rejected: 0,
      };
    });
    const bucketMap = new Map(buckets.map((b) => [b.key, b]));
    for (const row of recentWeek) {
      const d = new Date(row.createdAt);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const b = bucketMap.get(key);
      if (!b) continue;
      b.value += 1;
      if (row.status === 'published' || row.status === 'approved') b.approved += 1;
      if (row.status === 'rejected' || row.status === 'removed') b.rejected += 1;
    }

    const catById = new Map(categories.map((c) => [c.id, c]));
    const topicMix = topicGroups
      .map((g) => {
        const cat = g.categoryId ? catById.get(g.categoryId) : null;
        return {
          slug: cat?.slug ?? 'other',
          nameEn: cat?.nameEn ?? 'Other',
          nameAm: cat?.nameAm ?? 'ሌላ',
          count: g._count._all,
        };
      })
      .sort((a, b) => b.count - a.count);

    return {
      users,
      confessions,
      published,
      pending,
      rejected,
      openReports,
      submissions24h,
      activity7d: buckets.map(({ day, dayAm, value, approved, rejected: rej }) => ({
        day,
        dayAm,
        value,
        approved,
        rejected: rej,
      })),
      topicMix,
    };
  });
};
