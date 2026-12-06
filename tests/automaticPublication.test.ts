import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  transaction: vi.fn(),
  lock: vi.fn(),
  aggregate: vi.fn(),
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
      create: state.create,
    },
  };
}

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
