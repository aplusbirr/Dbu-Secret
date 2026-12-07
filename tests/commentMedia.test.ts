import Fastify, { type FastifyInstance } from 'fastify';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commentEditSchema, commentSchema } from '@dbu/validation';
import { CommentMediaError, commentSignatureMatches, decodeCommentMedia } from '../apps/api/src/commentMedia';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), upsert: vi.fn() },
  confession: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  comment: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
    update: vi.fn(),
  },
  report: { create: vi.fn(), count: vi.fn(async () => 0) },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: vi.fn(),
  createPendingConfession: vi.fn(),
  readAutoPublish: async () => false,
  Prisma: { join: (values: unknown[]) => values },
}));

vi.mock('../apps/api/src/env.js', () => ({
  env: {
    JWT_SECRET: 'test-secret',
    TELEGRAM_BOT_TOKEN: '',
    ADMIN_TELEGRAM_IDS: [],
    ADMIN_URL: 'https://example.test/admin',
  },
}));

vi.mock('../apps/api/src/media.js', () => ({
  MediaError: class MediaError extends Error {},
  claimUpload: vi.fn(),
  createUploadSlot: vi.fn(),
  decodeMedia: vi.fn(),
  mediaInfo: vi.fn(async () => null),
  removeMedia: vi.fn(),
  saveMedia: vi.fn(),
  sendMedia: vi.fn(),
  uploadRequestProblem: vi.fn(),
  verifyUploadToken: vi.fn(),
}));

vi.mock('../apps/api/src/notify.js', () => ({
  notifyAdminsNewReport: vi.fn(async () => undefined),
  notifyAdminsNewSubmission: vi.fn(),
  notifyComment: vi.fn(async () => true),
  notifyCommentReply: vi.fn(async () => true),
  notifyCommentPosted: vi.fn(async () => true),
  notifyNewConfessionToUsers: vi.fn(),
  notifyPublished: vi.fn(),
  notifyReceived: vi.fn(),
}));

const alertAdminsCommentMediaMock = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../apps/api/src/adminAlerts.js', () => ({
  alertAdminsCommentMedia: alertAdminsCommentMediaMock,
}));

vi.mock('../apps/api/src/background.js', () => ({ inBackground: vi.fn() }));
vi.mock('../apps/api/src/staffAuth.js', () => ({ activeAdmin: vi.fn(async () => null) }));
vi.mock('../apps/api/src/userAliases.js', () => ({ ensureUsername: vi.fn(async () => 'Bold River') }));

import { confessionRoutes } from '../apps/api/src/routes/confessions';
import { notifyCommentActivity } from '../apps/api/src/commentNotices';
import { notifyComment } from '../apps/api/src/notify';

const PNG_BYTES = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
const OGG_BYTES = Buffer.from([79, 103, 103, 83, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
const WEBM_BYTES = Buffer.from([26, 69, 223, 163, 159, 66, 134, 129, 1, 66, 247, 129]);
const CONFESSION = '11111111-1111-4111-8111-111111111111';
const COMMENT = '22222222-2222-4222-8222-222222222222';

describe('comment media validation and decoding', () => {
  it('strips MIME parameters and allows empty text only when media is attached', () => {
    const voice = commentSchema.safeParse({
      content: '',
      media: { mime: 'audio/webm;codecs=opus', data: WEBM_BYTES.toString('base64'), seconds: 12 },
    });
    expect(voice.success).toBe(true);
    if (voice.success) {
      expect(voice.data.media?.mime).toBe('audio/webm');
    }

    expect(commentSchema.safeParse({ content: '   ' }).success).toBe(false);
    expect(commentEditSchema.safeParse({ content: '' }).success).toBe(false);
  });

  it('checks magic bytes and rejects mismatched formats', () => {
    expect(commentSignatureMatches('image/png', PNG_BYTES)).toBe(true);
    expect(commentSignatureMatches('audio/ogg', OGG_BYTES)).toBe(true);
    expect(commentSignatureMatches('audio/webm', WEBM_BYTES)).toBe(true);

    const decoded = decodeCommentMedia({ mime: 'image/png', data: PNG_BYTES.toString('base64') });
    expect(decoded.info).toMatchObject({ kind: 'photo', mime: 'image/png', size: PNG_BYTES.length });

    expect(() =>
      decodeCommentMedia({ mime: 'image/jpeg', data: PNG_BYTES.toString('base64') }),
    ).toThrow(CommentMediaError);
  });
});

describe('comment media API routes and notices', () => {
  let app: FastifyInstance;
  let mediaDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    mediaDir = mkdtempSync(join(tmpdir(), 'dbu-comment-media-'));
    vi.stubEnv('MEDIA_STORAGE', 'disk');
    vi.stubEnv('MEDIA_DIR', mediaDir);

    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1' });
    prismaMock.user.upsert.mockResolvedValue({ id: 'user-1', isBanned: false });
    prismaMock.confession.findUnique.mockResolvedValue({ status: 'published', confessionNumber: 42, authorId: 'author-1' });
    prismaMock.comment.count.mockResolvedValue(0);
    prismaMock.comment.findFirst.mockResolvedValue(null);
    prismaMock.$executeRaw.mockResolvedValue(1);
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => unknown) => cb(prismaMock));
    prismaMock.comment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: data.id ?? COMMENT,
      content: data.content,
      createdAt: new Date('2026-12-07T02:00:00Z'),
    }));

    app = Fastify();
    await app.register(confessionRoutes, { prefix: '/api/v1/confessions' });
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
    rmSync(mediaDir, { recursive: true, force: true });
  });

  it('stores and serves a photo comment without requiring caption text', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/confessions/${CONFESSION}/comments`,
      headers: { 'x-anonymous-id': 'student-device-1' },
      payload: {
        content: '',
        media: { mime: 'image/png', data: PNG_BYTES.toString('base64') },
      },
    });

    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.media).toEqual({ kind: 'photo', mime: 'image/png', seconds: null });
    expect(alertAdminsCommentMediaMock).toHaveBeenCalledWith(created.id);

    prismaMock.comment.findFirst.mockResolvedValueOnce({ id: created.id });
    const mediaRes = await app.inject({
      method: 'GET',
      url: `/api/v1/confessions/${CONFESSION}/comments/${created.id}/media`,
    });
    expect(mediaRes.statusCode).toBe(200);
    expect(mediaRes.headers['content-type']).toContain('image/png');
    expect(Buffer.from(mediaRes.rawPayload)).toEqual(PNG_BYTES);
  });

  it('includes attachment metadata when reporting a media comment', async () => {
    prismaMock.comment.findUnique.mockResolvedValueOnce({
      id: COMMENT,
      confessionId: CONFESSION,
      content: '',
      status: 'published',
      mediaKind: 'voice',
      mediaSeconds: 18,
    });
    prismaMock.report.create.mockResolvedValueOnce({ id: 'rep-1', status: 'open', createdAt: new Date() });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/confessions/${CONFESSION}/comments/${COMMENT}/report`,
      headers: { 'x-anonymous-id': 'student-device-2' },
      payload: { reason: 'other', note: 'loud audio' },
    });

    expect(res.statusCode).toBe(201);
    expect(prismaMock.report.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        details: expect.stringContaining('[Voice note (18s)]'),
      }),
    }));
  });

  it('quotes localized media labels in comment notices when text is empty', async () => {
    prismaMock.comment.findUnique.mockResolvedValueOnce({
      id: COMMENT,
      content: '',
      mediaKind: 'voice',
      createdAt: new Date('2026-12-07T02:00:00Z'),
      replyToId: null,
      author: { id: 'writer-1', telegramId: 111n },
      replyTo: null,
      confession: { confessionNumber: 42, author: { id: 'author-1', telegramId: 222n, language: 'am' } },
    });

    await notifyCommentActivity(COMMENT);
    expect(notifyComment).toHaveBeenCalledWith(expect.objectContaining({
      body: '🎤 የድምጽ መልእክት',
    }));
  });
});
