import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  transaction: vi.fn(),
  lock: vi.fn(),
  aggregate: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@prisma/client', () => ({
  PrismaClient: class {
    $transaction = state.transaction;
  },
}));

import { createPublishedConfession } from '../packages/database/src/index';

beforeEach(() => {
  vi.clearAllMocks();
  state.transaction.mockImplementation(async (run: (tx: unknown) => Promise<unknown>) =>
    run({
      $queryRaw: state.lock,
      confession: {
        aggregate: state.aggregate,
        create: state.create,
      },
    }));
  state.lock.mockResolvedValue([]);
  state.aggregate.mockResolvedValue({ _max: { confessionNumber: 8 } });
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
