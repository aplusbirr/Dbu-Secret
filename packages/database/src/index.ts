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

/*
 * Confessions go live without review, and each one messages every subscriber, so one account may
 * publish only a few in a row and a handful a day.
 */
export const POSTING_LIMITS = {
  burst: { max: 3, minutes: 10 },
  daily: { max: 10, minutes: 24 * 60 },
} as const;

export class PostingLimitError extends Error {
  readonly limit: keyof typeof POSTING_LIMITS;
  readonly max: number;
  readonly minutes: number;

  constructor(limit: keyof typeof POSTING_LIMITS) {
    const { max, minutes } = POSTING_LIMITS[limit];
    super(`At most ${max} confessions in ${minutes} minutes.`);
    this.name = 'PostingLimitError';
    this.limit = limit;
    this.max = max;
    this.minutes = minutes;
  }
}

/** Throws a PostingLimitError when the author has used up a limit. Run it while holding the numbering lock. */
async function checkPostingLimits(tx: Prisma.TransactionClient, authorId: string): Promise<void> {
  const now = Date.now();
  const since = (minutes: number) => now - minutes * 60_000;
  const recent = await tx.confession.findMany({
    where: { authorId, createdAt: { gte: new Date(since(POSTING_LIMITS.daily.minutes)) } },
    select: { createdAt: true },
  });
  const inBurst = recent.filter((post) => post.createdAt.getTime() >= since(POSTING_LIMITS.burst.minutes)).length;
  if (inBurst >= POSTING_LIMITS.burst.max) throw new PostingLimitError('burst');
  if (recent.length >= POSTING_LIMITS.daily.max) throw new PostingLimitError('daily');
}

export async function createPublishedConfession(
  input: Pick<Prisma.ConfessionUncheckedCreateInput, 'id' | 'content' | 'language' | 'authorId' | 'categoryId'>,
) {
  return prisma.$transaction(async (tx) => {
    const number = await nextConfessionNumber(tx);
    // The lock is held from here on, so two quick taps can't both slip under a limit.
    if (input.authorId) await checkPostingLimits(tx, input.authorId);
    const confession = await tx.confession.create({
      data: { ...input, status: 'published', confessionNumber: number },
    });
    return { confession, number };
  });
}
