import { PrismaClient } from '@prisma/client';

let prisma: PrismaClient;
try {
  prisma = new PrismaClient();
} catch {
  console.warn('[AI Studio] Database not connected — using mock');
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d: { data?: unknown }) => d?.data ?? {},
    update: async (d: { data?: unknown }) => d?.data ?? {},
    delete: async () => ({}),
    count: async () => 0,
    aggregate: async () => ({ _max: { confessionNumber: 0 } }),
    groupBy: async () => [],
  };
  prisma = new Proxy({} as PrismaClient, {
    get: (_target, prop) => {
      if (prop === '$queryRaw') return async () => [];
      if (prop === '$transaction') return async (fn: unknown) => (typeof fn === 'function' ? fn(prisma) : []);
      return noOp;
    },
  });
}

export { prisma };
export * from '@prisma/client';
