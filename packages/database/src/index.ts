import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export { prisma };
export * from '@prisma/client';

const CONFESSION_NUMBER_LOCK = 0x4442555345435245n;

/** The next free confession number. Holds a lock until the transaction ends, so two posts never share one. */
export async function nextConfessionNumber(tx: Prisma.TransactionClient): Promise<number> {
  // $executeRaw, not $queryRaw: the lock function returns `void`, a column Prisma cannot read.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CONFESSION_NUMBER_LOCK})`;
  const latest = await tx.confession.aggregate({
    where: { confessionNumber: { not: null } },
    _max: { confessionNumber: true },
  });
  return (latest._max.confessionNumber ?? 0) + 1;
}

export async function createPublishedConfession(
  input: Pick<Prisma.ConfessionUncheckedCreateInput, 'id' | 'content' | 'language' | 'authorId' | 'categoryId'>,
) {
  return prisma.$transaction(async (tx) => {
    const number = await nextConfessionNumber(tx);
    const confession = await tx.confession.create({
      data: { ...input, status: 'published', confessionNumber: number },
    });
    return { confession, number };
  });
}
