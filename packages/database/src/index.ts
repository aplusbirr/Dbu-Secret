import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export { prisma };
export * from '@prisma/client';

const CONFESSION_NUMBER_LOCK = 0x4442555345435245n;

/** Holds the posting lock until the transaction ends, so posts are numbered and counted one at a time. */
async function takePostingLock(tx: Prisma.TransactionClient): Promise<void> {
  // $executeRaw, not $queryRaw: the lock function returns `void`, a column Prisma cannot read.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CONFESSION_NUMBER_LOCK})`;
}

/** The next free confession number. Holds a lock until the transaction ends, so two posts never share one. */
export async function nextConfessionNumber(tx: Prisma.TransactionClient): Promise<number> {
  await takePostingLock(tx);
  const latest = await tx.confession.aggregate({
    where: { confessionNumber: { not: null } },
    _max: { confessionNumber: true },
  });
  return (latest._max.confessionNumber ?? 0) + 1;
}

/** The settings row, in bot_menu_settings, that holds the staff console's Auto-post switch. */
export const PUBLISHING_SETTING_ID = 'publishing';

/** The settings row, in bot_menu_settings, that holds dynamic Telegram bot admins. */
export const BOT_ADMINS_SETTING_ID = 'bot_admins';

const BOT_ADMINS_LOCK = 0x444255424f544144n;

/**
 * Reads the raw bot_admins JSON config from bot_menu_settings.
 * Returns null if the row is missing or unreadable so callers fail safe.
 */
export async function readBotAdminsRaw(client: Pick<PrismaClient, '$queryRaw'> | Prisma.TransactionClient = prisma): Promise<unknown> {
  try {
    if (typeof client?.$queryRaw !== 'function') return null;
    const rows = await client.$queryRaw<Array<{ config: unknown }>>`
      SELECT config FROM bot_menu_settings WHERE id = ${BOT_ADMINS_SETTING_ID} LIMIT 1
    `;
    return rows?.[0]?.config ?? null;
  } catch (error) {
    console.warn(`[database] Could not read bot_admins setting: ${(error as Error).message}`);
    return null;
  }
}

export async function writeBotAdminsRaw(
  config: unknown,
  tx: Prisma.TransactionClient,
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO bot_menu_settings (id, config, updated_at)
    VALUES (${BOT_ADMINS_SETTING_ID}, ${JSON.stringify(config)}::jsonb, NOW())
    ON CONFLICT (id) DO UPDATE
    SET config = EXCLUDED.config, updated_at = NOW()
  `;
}

export async function withBotAdminsTransaction<T>(
  work: (tx: Prisma.TransactionClient, currentRaw: unknown) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    if (typeof tx.$executeRaw === 'function') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOT_ADMINS_LOCK})`;
    }
    const currentRaw = await readBotAdminsRaw(tx);
    return work(tx, currentRaw);
  });
}

/**
 * Whether the staff console's Auto-post switch is on. Off unless an admin turned it on: a missing,
 * malformed or unreadable setting means every confession waits for an admin's approval.
 */
export async function readAutoPublish(): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<Array<{ config: unknown }>>`
      SELECT config FROM bot_menu_settings WHERE id = ${PUBLISHING_SETTING_ID} LIMIT 1
    `;
    const config = rows[0]?.config as { autoPublish?: unknown } | null | undefined;
    return config?.autoPublish === true;
  } catch (error) {
    console.warn(`[database] Could not read the Auto-post setting; treating it as off: ${(error as Error).message}`);
    return false;
  }
}

/*
 * A published confession messages every subscriber, and a waiting one alerts every admin, so one
 * account may send only a few in a row and a handful a day.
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

/** A confession that waits for an admin's approval: no number yet, and the same posting limits. */
export async function createPendingConfession(
  input: Pick<Prisma.ConfessionUncheckedCreateInput, 'id' | 'content' | 'language' | 'authorId' | 'categoryId'>,
) {
  return prisma.$transaction(async (tx) => {
    // The same lock as numbering, so two quick taps can't both slip under a limit.
    await takePostingLock(tx);
    if (input.authorId) await checkPostingLimits(tx, input.authorId);
    const confession = await tx.confession.create({ data: { ...input, status: 'pending' } });
    return { confession };
  });
}
