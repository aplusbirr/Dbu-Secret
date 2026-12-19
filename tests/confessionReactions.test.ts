import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ rows: [] as Array<{ confessionId: string; telegramId: bigint; kind: string }> }));
const prismaMock = vi.hoisted(() => ({
  confession: { findUnique: vi.fn() },
  user: { upsert: vi.fn() },
  reaction: { findMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const txMock = {
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  reaction: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
  },
};

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: vi.fn(),
  Prisma: { join: (values: unknown[]) => values },
}));
vi.mock('../apps/api/src/env.js', () => ({ env: { JWT_SECRET: 'test-secret', TELEGRAM_BOT_TOKEN: '' } }));
vi.mock('../apps/api/src/media.js', () => ({
  MediaError: class MediaError extends Error {},
  claimUpload: vi.fn(),
  createUploadSlot: vi.fn(),
  decodeMedia: vi.fn(),
  mediaInfo: vi.fn(),
  removeMedia: vi.fn(),
  saveMedia: vi.fn(),
  sendMedia: vi.fn(),
  uploadRequestProblem: vi.fn(),
  verifyUploadToken: vi.fn(),
}));
vi.mock('../apps/api/src/notify.js', () => ({
  notifyAdminsNewReport: vi.fn(),
  notifyAdminsNewSubmission: vi.fn(),
  notifyComment: vi.fn(),
  notifyReceived: vi.fn(),
}));
vi.mock('../apps/api/src/background.js', () => ({ inBackground: vi.fn() }));
vi.mock('../apps/api/src/staffAuth.js', () => ({ activeAdmin: vi.fn(async () => null) }));
vi.mock('../apps/api/src/userAliases.js', () => ({ ensureUsername: vi.fn(async () => 'Anonymous Cedar') }));
vi.mock('../apps/api/src/botAdmins.js', () => ({ botStaffAccessFor: vi.fn(async () => ({ isStaff: false })) }));

import { confessionRoutes } from '../apps/api/src/routes/confessions';

const CONFESSION_ID = '11111111-1111-4111-8111-111111111111';
const HEADERS = { 'x-anonymous-id': 'stable-reaction-author' };
let app: FastifyInstance;

beforeEach(async () => {
  state.rows = [];
  prismaMock.confession.findUnique.mockReset().mockResolvedValue({ id: CONFESSION_ID, status: 'published' });
  prismaMock.user.upsert.mockReset().mockResolvedValue({ id: 'user-1', isBanned: false });
  prismaMock.$queryRaw.mockReset().mockResolvedValue([]);
  prismaMock.$transaction.mockReset().mockImplementation((callback) => callback(txMock));
  // The lock function returns `void`, which Prisma cannot read back: $queryRaw really does fail this way.
  txMock.$queryRaw.mockReset().mockRejectedValue(new Error("Failed to deserialize column of type 'void'"));
  txMock.$executeRaw.mockReset().mockResolvedValue(1);
  txMock.reaction.findMany.mockReset().mockImplementation(async () => state.rows.map(({ kind }) => ({ kind })));
  txMock.reaction.deleteMany.mockReset().mockImplementation(async () => {
    const count = state.rows.length;
    state.rows = [];
    return { count };
  });
  txMock.reaction.create.mockReset().mockImplementation(async ({ data }) => {
    state.rows.push(data);
    return data;
  });
  app = Fastify();
  await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
});

afterEach(async () => {
  await app.close();
});

describe('reaction toggles', () => {
  it('serializes toggles and leaves one current reaction per user and confession', async () => {
    const post = (kind: string) => app.inject({
      method: 'POST',
      url: `/api/v1/confessions/${CONFESSION_ID}/reactions`,
      headers: HEADERS,
      payload: { kind },
    });

    expect((await post('like')).json().active).toBe(true);
    expect(state.rows.map((row) => row.kind)).toEqual(['like']);
    expect((await post('like')).json().active).toBe(false);
    expect(state.rows).toEqual([]);
    expect((await post('love')).json().active).toBe(true);
    expect(state.rows.map((row) => row.kind)).toEqual(['love']);
    expect((await post('vomit')).json().active).toBe(true);
    expect(state.rows.map((row) => row.kind)).toEqual(['vomit']);
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(4);
  });
});
