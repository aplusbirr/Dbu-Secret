import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  transaction: vi.fn(),
  lock: vi.fn(),
  aggregate: vi.fn(),
  recent: vi.fn(),
  create: vi.fn(),
  order: [] as string[],
}));

vi.mock('@prisma/client', () => ({
  PrismaClient: class {
    $transaction = state.transaction;
  },
}));

import { createPublishedConfession, nextConfessionNumber } from '../packages/database/src/index';

/*
 * A transaction client that behaves like Prisma 5.22 against Postgres. pg_advisory_xact_lock returns
 * `void`, and Prisma cannot read a void column, so $queryRaw on it fails at runtime (checked against
 * the real database). $executeRaw runs the same statement and only reports a row count.
 */
function transactionClient() {
  return {
    $queryRaw: async (sql: TemplateStringsArray) => {
      if (sql.join('').includes('pg_advisory_xact_lock')) {
        throw new Error("Raw query failed. Code: `N/A`. Message: `Failed to deserialize column of type 'void'.`");
      }
      return [];
    },
    $executeRaw: state.lock,
    confession: {
      aggregate: state.aggregate,
      findMany: state.recent,
      create: state.create,
    },
  };
}

const minutesAgo = (minutes: number) => ({ createdAt: new Date(Date.now() - minutes * 60_000) });
const NEW_POST = {
  content: 'A confession that is published automatically.',
  language: 'en',
  authorId: 'author-1',
  categoryId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  state.order.length = 0;
  state.transaction.mockImplementation(async (run: (tx: unknown) => Promise<unknown>) => run(transactionClient()));
  state.lock.mockImplementation(async () => {
    state.order.push('lock');
    return 1;
  });
  state.aggregate.mockImplementation(async () => {
    state.order.push('highest number');
    return { _max: { confessionNumber: 8 } };
  });
  state.recent.mockImplementation(async () => {
    state.order.push('recent posts');
    return [];
  });
  state.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => data);
});

describe('automatic confession publication', () => {
  it('assigns the next unique number and creates the confession as published in one transaction', async () => {
    const result = await createPublishedConfession({
      content: 'A confession that is published automatically.',
      language: 'en',
      authorId: 'author-1',
      categoryId: null,
    });

    expect(state.transaction).toHaveBeenCalledTimes(1);
    expect(state.lock.mock.calls[0]?.[0].join('')).toContain('pg_advisory_xact_lock');
    expect(state.aggregate).toHaveBeenCalledWith({
      where: { confessionNumber: { not: null } },
      _max: { confessionNumber: true },
    });
    expect(state.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        content: 'A confession that is published automatically.',
        status: 'published',
        confessionNumber: 9,
      }),
    });
    expect(result.number).toBe(9);
    expect(result.confession.status).toBe('published');
  });
});

describe('posting limits', () => {
  it("reads the author's posts from the last day while holding the numbering lock", async () => {
    await createPublishedConfession(NEW_POST);

    expect(state.order).toEqual(['lock', 'highest number', 'recent posts']);
    const query = state.recent.mock.calls[0]?.[0];
    expect(query).toEqual({ where: { authorId: 'author-1', createdAt: { gte: expect.any(Date) } }, select: { createdAt: true } });
    expect(Date.now() - query.where.createdAt.gte.getTime()).toBeGreaterThanOrEqual(24 * 60 * 60_000 - 1000);
    expect(Date.now() - query.where.createdAt.gte.getTime()).toBeLessThanOrEqual(24 * 60 * 60_000 + 1000);
  });

  it('refuses a fourth confession within ten minutes', async () => {
    state.recent.mockResolvedValueOnce([minutesAgo(1), minutesAgo(4), minutesAgo(9)]);

    await expect(createPublishedConfession(NEW_POST)).rejects.toMatchObject({
      name: 'PostingLimitError',
      limit: 'burst',
      max: 3,
      minutes: 10,
    });
    expect(state.create).not.toHaveBeenCalled();
  });

  it('lets the author post again once those ten minutes have passed', async () => {
    state.recent.mockResolvedValueOnce([minutesAgo(11), minutesAgo(12), minutesAgo(13)]);

    await expect(createPublishedConfession(NEW_POST)).resolves.toMatchObject({ number: 9 });
  });

  it('refuses an eleventh confession within a day', async () => {
    state.recent.mockResolvedValueOnce(Array.from({ length: 10 }, (_, index) => minutesAgo(60 + index * 120)));

    await expect(createPublishedConfession(NEW_POST)).rejects.toMatchObject({
      name: 'PostingLimitError',
      limit: 'daily',
      max: 10,
      minutes: 24 * 60,
    });
    expect(state.create).not.toHaveBeenCalled();
  });
});

describe('confession numbers', () => {
  it('takes the numbering lock before reading the highest number', async () => {
    await expect(nextConfessionNumber(transactionClient() as never)).resolves.toBe(9);
    expect(state.order).toEqual(['lock', 'highest number']);
  });

  it('starts at 1 when no confession has a number yet', async () => {
    state.aggregate.mockResolvedValueOnce({ _max: { confessionNumber: null } });
    await expect(nextConfessionNumber(transactionClient() as never)).resolves.toBe(1);
  });
});
