import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), updateMany: vi.fn(), upsert: vi.fn(), findMany: vi.fn() },
  confession: { findUnique: vi.fn(), create: vi.fn(), groupBy: vi.fn() },
  category: { findUnique: vi.fn() },
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  createPublishedConfession: vi.fn(),
}));
const notifyMock = vi.hoisted(() => ({
  notifyAdminsNewSubmission: vi.fn(async () => undefined),
  notifyAdminsNewReport: vi.fn(async () => undefined),
  notifyComment: vi.fn(async () => undefined),
  notifyReceived: vi.fn(async () => undefined),
  notifyNewConfessionToUsers: vi.fn(async () => undefined),
  notifyPublished: vi.fn(async () => undefined),
}));

vi.mock('@dbu/database', () => ({
  prisma: prismaMock,
  createPublishedConfession: prismaMock.createPublishedConfession,
  createPendingConfession: vi.fn(),
  // These tests cover a Telegram post going live, which happens while Auto-post is on.
  readAutoPublish: async () => true,
  Prisma: { join: (values: unknown[]) => values },
}));
vi.mock('../apps/api/src/env.js', () => ({
  env: { JWT_SECRET: 'test-secret-for-upload-tokens', TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_IDS: [], ADMIN_URL: 'https://example.test/admin' },
}));
vi.mock('../apps/api/src/notify.js', () => notifyMock);
// "tg:<id>" stands in for initData that Telegram signed for that account.
vi.mock('../apps/api/src/telegramAuth.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../apps/api/src/telegramAuth.js')>()),
  verifyInitData: (raw: string) =>
    raw.startsWith('tg:') ? { telegramId: BigInt(raw.slice(3)), language: 'en', isTelegram: true } : null,
}));

import {
  MediaError,
  claimUpload,
  createUploadSlot,
  decodeMedia,
  mediaForStaff,
  mediaInfo,
  readMedia,
  removeMedia,
  resetMediaStore,
  saveMedia,
  sendMedia,
  verifyUploadToken,
} from '../apps/api/src/media';
import { confessionRoutes } from '../apps/api/src/routes/confessions';
import { describeQueue } from '../apps/api/src/queueDetails';

const SECRET = 'test-secret-for-upload-tokens';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00');
const MOV = Buffer.from('0000ftypqt  0000');
const CONTENT = 'A confession long enough to pass validation.';

/* ---------- a fake bucket behind S3Client.send ---------- */

const bucket = new Map<string, { body: Buffer; type: string }>();
let failHead: Error | null = null;

function notFound() {
  return Object.assign(new Error('NotFound'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });
}

function useObjectStorage() {
  vi.stubEnv('MEDIA_STORAGE', '');
  vi.stubEnv('MEDIA_S3_ENDPOINT', 'https://storage.test');
  vi.stubEnv('MEDIA_S3_ACCESS_KEY_ID', 'test-access-key');
  vi.stubEnv('MEDIA_S3_SECRET_ACCESS_KEY', 'test-secret-key');
  vi.stubEnv('MEDIA_S3_REGION', 'us-east-2');
  vi.stubEnv('MEDIA_BUCKET', 'confession-media');
  resetMediaStore();
}

const send = vi.fn(async (command: unknown) => {
  const input = (command as { input: { Key: string; Range?: string; Body?: Buffer; ContentType?: string } }).input;
  if (command instanceof HeadObjectCommand) {
    if (failHead) throw failHead;
    const object = bucket.get(input.Key);
    if (!object) throw notFound();
    return { ContentType: object.type, ContentLength: object.body.length };
  }
  if (command instanceof GetObjectCommand) {
    const object = bucket.get(input.Key);
    if (!object) throw notFound();
    const match = /^bytes=(\d+)-(\d+)$/.exec(input.Range ?? '');
    const bytes = match ? object.body.subarray(Number(match[1]), Number(match[2]) + 1) : object.body;
    return { Body: { transformToByteArray: async () => new Uint8Array(bytes) } };
  }
  if (command instanceof PutObjectCommand) {
    bucket.set(input.Key, { body: Buffer.from(input.Body ?? []), type: input.ContentType ?? '' });
    return {};
  }
  if (command instanceof DeleteObjectCommand) {
    bucket.delete(input.Key);
    return {};
  }
  throw new Error(`unexpected command ${(command as object).constructor.name}`);
});

let mediaDir = '';

beforeEach(async () => {
  vi.clearAllMocks();
  prismaMock.$queryRaw.mockResolvedValue([]);
  prismaMock.$executeRaw.mockResolvedValue(1);
  bucket.clear();
  failHead = null;
  mediaDir = await mkdtemp(join(tmpdir(), 'dbu-media-'));
  vi.stubEnv('MEDIA_DIR', mediaDir);
  vi.stubEnv('MEDIA_STORAGE', 'disk');
  resetMediaStore();
  vi.spyOn(S3Client.prototype, 'send').mockImplementation(send as never);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  resetMediaStore();
  await rm(mediaDir, { recursive: true, force: true });
});

describe('decodeMedia', () => {
  it('accepts a real PNG and reports its size', () => {
    const decoded = decodeMedia({ mime: 'image/png', data: PNG.toString('base64') });
    expect(decoded.info).toEqual({ type: 'image', mime: 'image/png', size: PNG.length });
  });

  it('accepts GIF images and QuickTime videos from mobile devices', () => {
    expect(decodeMedia({ mime: 'image/gif', data: GIF.toString('base64') }).info.mime).toBe('image/gif');
    expect(decodeMedia({ mime: 'video/quicktime', data: MOV.toString('base64') }).info.mime).toBe('video/quicktime');
  });

  it('rejects unsupported types, mismatched bytes and oversized files', () => {
    expect(() => decodeMedia({ mime: 'image/avif', data: PNG.toString('base64') })).toThrow(MediaError);
    expect(() => decodeMedia({ mime: 'image/jpeg', data: PNG.toString('base64') })).toThrow('do not match');
    const big = Buffer.alloc(10 * 1024 * 1024 + 1);
    PNG.copy(big);
    expect(() => decodeMedia({ mime: 'image/png', data: big.toString('base64') })).toThrow('10 MB');
  });
});

describe('attachments on disk (local development)', () => {
  it('saves, describes and removes a file, with no direct link or upload slot', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    await saveMedia(id, decodeMedia({ mime: 'image/png', data: PNG.toString('base64') }));

    expect(await mediaInfo(id)).toEqual({ type: 'image', mime: 'image/png', size: PNG.length });
    expect(await mediaForStaff(id)).toEqual({ type: 'image', mime: 'image/png', size: PNG.length });
    expect(await createUploadSlot({ owner: '42', mime: 'image/png', size: 70, secret: SECRET })).toBeNull();

    await removeMedia(id);
    expect(await mediaInfo(id)).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('reads back the bytes of a saved file, and nothing for a missing one', async () => {
    const id = '12121212-1212-4121-8121-121212121212';
    await saveMedia(id, decodeMedia({ mime: 'image/png', data: PNG.toString('base64') }));

    const read = await readMedia(id);
    expect(read?.info).toEqual({ type: 'image', mime: 'image/png', size: PNG.length });
    expect(read?.bytes.equals(PNG)).toBe(true);
    expect(await readMedia('13131313-1313-4131-8131-131313131313')).toBeNull();
  });
});

describe('attachments in object storage', () => {
  beforeEach(useObjectStorage);

  it('hands out a path-style PUT link signed over type and size', async () => {
    const slot = await createUploadSlot({ owner: '42', mime: 'video/quicktime', size: 1234, secret: SECRET });
    expect(slot).not.toBeNull();
    const url = new URL(slot!.url);
    expect(`${url.origin}${url.pathname}`).toBe(`https://storage.test/confession-media/uploads/${slot!.id}`);
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(url.searchParams.has('x-amz-checksum-crc32')).toBe(false);
    expect(slot!.headers).toEqual({ 'Content-Type': 'video/quicktime' });
  });

  it('supports Cloudflare R2 endpoints with auto region and MEDIA_S3_BUCKET', async () => {
    vi.stubEnv('MEDIA_S3_ENDPOINT', 'https://exampleaccount.r2.cloudflarestorage.com');
    vi.stubEnv('MEDIA_S3_REGION', '');
    vi.stubEnv('MEDIA_S3_BUCKET', 'dbu-r2-media');
    resetMediaStore();

    const slot = await createUploadSlot({ owner: '42', mime: 'image/png', size: 128, secret: SECRET });
    expect(slot).not.toBeNull();
    const url = new URL(slot!.url);
    expect(`${url.origin}${url.pathname}`).toBe(`https://exampleaccount.r2.cloudflarestorage.com/dbu-r2-media/uploads/${slot!.id}`);
    expect(url.searchParams.get('X-Amz-Credential')).toContain('/auto/s3/aws4_request');
  });

  it('accepts an upload token only for the same person, upload and time window', async () => {
    const slot = (await createUploadSlot({ owner: '42', mime: 'image/png', size: 70, secret: SECRET }))!;
    expect(verifyUploadToken(slot.token, slot.id, '42', SECRET)).toBe(true);
    expect(verifyUploadToken(slot.token, slot.id, '43', SECRET)).toBe(false);
    expect(verifyUploadToken(slot.token, '22222222-2222-4222-8222-222222222222', '42', SECRET)).toBe(false);
    expect(verifyUploadToken(`${slot.token}x`, slot.id, '42', SECRET)).toBe(false);
    expect(verifyUploadToken(slot.token, slot.id, '42', SECRET, Date.now() + 2 * 60 * 60 * 1000)).toBe(false);
  });

  it('reads the bytes of a stored attachment, and nothing for a missing one', async () => {
    const id = '14141414-1414-4141-8141-141414141414';
    bucket.set(`confessions/${id}`, { body: MOV, type: 'video/quicktime' });

    const read = await readMedia(id);
    expect(read?.info).toEqual({ type: 'video', mime: 'video/quicktime', size: MOV.length });
    expect(read?.bytes.equals(MOV)).toBe(true);
    expect(await readMedia('15151515-1515-4151-8151-151515151515')).toBeNull();
  });

  it('claims a finished upload and remembers its details', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    bucket.set(`confessions/${id}`, { body: PNG, type: 'image/png' });

    expect(await claimUpload(id)).toEqual({ type: 'image', mime: 'image/png', size: PNG.length });
    send.mockClear();
    expect(await mediaInfo(id)).toEqual({ type: 'image', mime: 'image/png', size: PNG.length });
    expect(send).not.toHaveBeenCalled();
  });

  it('moves a finished upload out of reach of its link, without its location', async () => {
    const id = '36363636-3636-4363-8363-363636363636';
    const text = Buffer.from('GPS-9.67N');
    const chunk = Buffer.alloc(12 + text.length);
    chunk.writeUInt32BE(text.length, 0);
    chunk.write('tEXt', 4);
    text.copy(chunk, 8);
    // IHDR ends at byte 33; the private chunk goes right after it.
    const located = Buffer.concat([PNG.subarray(0, 33), chunk, PNG.subarray(33)]);
    bucket.set(`uploads/${id}`, { body: located, type: 'image/png' });

    expect(await claimUpload(id)).toEqual({ type: 'image', mime: 'image/png', size: PNG.length });
    expect(bucket.has(`uploads/${id}`)).toBe(false);
    expect(bucket.get(`confessions/${id}`)?.body.equals(PNG)).toBe(true);
  });

  it('deletes an upload whose bytes do not match its type, and reports a missing one', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    bucket.set(`confessions/${id}`, { body: PNG, type: 'video/mp4' });
    await expect(claimUpload(id)).rejects.toThrow('do not match');
    expect(bucket.has(`confessions/${id}`)).toBe(false);

    await expect(claimUpload(id)).rejects.toThrow('did not finish uploading');
  });

  it('deletes an upload over the size limit', async () => {
    const id = '55555555-5555-4555-8555-555555555555';
    const big = Buffer.alloc(10 * 1024 * 1024 + 1);
    PNG.copy(big);
    bucket.set(`confessions/${id}`, { body: big, type: 'image/png' });
    await expect(claimUpload(id)).rejects.toThrow('10 MB');
    expect(bucket.has(`confessions/${id}`)).toBe(false);
  });

  it('gives staff the same direct link for the whole hour', async () => {
    const id = '66666666-6666-4666-8666-666666666666';
    bucket.set(`confessions/${id}`, { body: PNG, type: 'image/png' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:05:00Z'));
    const first = await mediaForStaff(id);
    vi.setSystemTime(new Date('2026-12-05T10:55:00Z'));
    const second = await mediaForStaff(id);
    vi.setSystemTime(new Date('2026-12-05T11:01:00Z'));
    const third = await mediaForStaff(id);

    expect(first).toMatchObject({ type: 'image', mime: 'image/png', size: PNG.length });
    expect(first!.url).toBe(second!.url);
    expect(third!.url).not.toBe(first!.url);
    const signed = new URL(first!.url!).searchParams;
    expect(signed.get('X-Amz-Date')).toBe('20261205T100000Z');
    expect(signed.get('X-Amz-Expires')).toBe('7200');
  });

  it('treats a missing object as no attachment and survives a storage error', async () => {
    expect(await mediaInfo('77777777-7777-4777-8777-777777777777')).toBeNull();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    failHead = new Error('connection reset');
    expect(await mediaInfo('88888888-8888-4888-8888-888888888888')).toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it('redirects media requests to a signed link instead of streaming through the API', async () => {
    const id = '99999999-9999-4999-8999-999999999999';
    bucket.set(`confessions/${id}`, { body: PNG, type: 'image/png' });
    const headers: Record<string, string> = {};
    const reply = {
      statusCode: 200,
      code(status: number) { this.statusCode = status; return this; },
      header(name: string, value: string) { headers[name] = value; return this; },
      send: vi.fn(function (this: unknown) { return this; }),
    };
    await sendMedia(id, { headers: {} } as never, reply as never);
    expect(reply.statusCode).toBe(302);
    expect(headers.Location).toContain(`/confession-media/confessions/${id}?`);
    expect(headers['Cache-Control']).toBe('private, max-age=300');
  });
});

describe('confession upload routes', () => {
  async function app() {
    const server = Fastify();
    await server.register(confessionRoutes, { prefix: '/api/v1/confessions' });
    return server;
  }

  beforeEach(() => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.user.upsert.mockResolvedValue({ id: 'user-1', telegramId: -1n, language: 'en', isBanned: false });
    prismaMock.confession.findUnique.mockResolvedValue(null);
    prismaMock.category.findUnique.mockResolvedValue(null);
    prismaMock.createPublishedConfession.mockImplementation(async (data: { id: string; content: string }) => ({
      confession: {
        id: data.id,
        content: data.content,
        status: 'published',
        createdAt: new Date('2026-12-05T10:00:00Z'),
      },
      number: 42,
    }));
  });

  it('needs an identity and a supported file', async () => {
    const server = await app();
    const anonymous = await server.inject({ method: 'POST', url: '/api/v1/confessions/uploads', payload: { mime: 'image/png', size: 70 } });
    expect(anonymous.statusCode).toBe(401);
    const gif = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions/uploads',
      headers: { 'x-anonymous-id': 'route-unsupported' },
      payload: { mime: 'application/pdf', size: 70 },
    });
    expect(gif.statusCode).toBe(400);
    const huge = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions/uploads',
      headers: { 'x-anonymous-id': 'route-huge' },
      payload: { mime: 'video/mp4', size: 21 * 1024 * 1024 },
    });
    expect(huge.json().error.message).toBe('Videos must be 20 MB or smaller.');
  });

  it('asks for the file inline when attachments are stored on disk', async () => {
    const res = await (await app()).inject({
      method: 'POST',
      url: '/api/v1/confessions/uploads',
      headers: { 'x-telegram-init-data': 'tg:1001' },
      payload: { mime: 'image/png', size: 70 },
    });
    expect(res.json()).toEqual({ mode: 'inline' });
  });

  it('gives browser visitors without a Telegram identity the inline path only', async () => {
    useObjectStorage();
    const res = await (await app()).inject({
      method: 'POST',
      url: '/api/v1/confessions/uploads',
      headers: { 'x-anonymous-id': 'route-browser' },
      payload: { mime: 'image/png', size: 70 },
    });
    expect(res.json()).toEqual({ mode: 'inline' });
  });

  it('refuses banned people and slows down repeated requests', async () => {
    useObjectStorage();
    const server = await app();
    prismaMock.user.findUnique.mockResolvedValueOnce({ isBanned: true });
    const banned = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions/uploads',
      headers: { 'x-telegram-init-data': 'tg:1002' },
      payload: { mime: 'image/png', size: 70 },
    });
    expect(banned.statusCode).toBe(403);

    const codes: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      const res = await server.inject({
        method: 'POST',
        url: '/api/v1/confessions/uploads',
        headers: { 'x-telegram-init-data': 'tg:1003' },
        payload: { mime: 'image/png', size: 70 },
      });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 8).every((code) => code === 200)).toBe(true);
    expect(codes[8]).toBe(429);
  });

  it('creates the confession under the upload id once the file has landed', async () => {
    useObjectStorage();
    const server = await app();
    const headers = { 'x-telegram-init-data': 'tg:1004' };
    const slotRes = await server.inject({ method: 'POST', url: '/api/v1/confessions/uploads', headers, payload: { mime: 'image/png', size: PNG.length } });
    const slot = slotRes.json();
    expect(slot.mode).toBe('direct');
    bucket.set(`confessions/${slot.id}`, { body: PNG, type: 'image/png' });

    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions',
      headers,
      payload: { language: 'en', upload: { id: slot.id, token: slot.token } },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().id).toBe(slot.id);
    expect(prismaMock.createPublishedConfession).toHaveBeenCalledWith(expect.objectContaining({
      id: slot.id,
      content: '',
    }));
    expect(notifyMock.notifyNewConfessionToUsers).toHaveBeenCalledWith(expect.objectContaining({
      confessionId: slot.id,
      number: 42,
    }));
  });

  it('rejects empty text-only submissions at the API boundary', async () => {
    const res = await (await app()).inject({
      method: 'POST',
      url: '/api/v1/confessions',
      headers: { 'x-telegram-init-data': 'tg:1010' },
      payload: { content: '', language: 'en' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain('Add an image or video');
    expect(prismaMock.confession.create).not.toHaveBeenCalled();
  });

  it('rejects another person’s upload token and a file that never arrived', async () => {
    useObjectStorage();
    const server = await app();
    const slot = (await server.inject({
      method: 'POST',
      url: '/api/v1/confessions/uploads',
      headers: { 'x-telegram-init-data': 'tg:1005' },
      payload: { mime: 'image/png', size: PNG.length },
    })).json();

    const stolen = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions',
      headers: { 'x-telegram-init-data': 'tg:1006' },
      payload: { content: CONTENT, language: 'en', upload: { id: slot.id, token: slot.token } },
    });
    expect(stolen.statusCode).toBe(400);
    expect(stolen.json().error.code).toBe('upload_expired');

    const missing = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions',
      headers: { 'x-telegram-init-data': 'tg:1005' },
      payload: { content: CONTENT, language: 'en', upload: { id: slot.id, token: slot.token } },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error.message).toContain('did not finish uploading');
    expect(prismaMock.confession.create).not.toHaveBeenCalled();
  });

  it('answers a resend of the same upload with the confession it already made', async () => {
    useObjectStorage();
    const server = await app();
    const headers = { 'x-telegram-init-data': 'tg:1007' };
    const slot = (await server.inject({ method: 'POST', url: '/api/v1/confessions/uploads', headers, payload: { mime: 'image/png', size: PNG.length } })).json();
    prismaMock.confession.findUnique.mockResolvedValueOnce({
      id: slot.id,
      status: 'pending',
      createdAt: new Date('2026-12-05T10:00:00Z'),
      authorId: 'user-1',
    });

    const res = await server.inject({
      method: 'POST',
      url: '/api/v1/confessions',
      headers,
      payload: { content: CONTENT, language: 'en', upload: { id: slot.id, token: slot.token } },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().id).toBe(slot.id);
    expect(prismaMock.confession.create).not.toHaveBeenCalled();
  });
});

describe('moderation queue details', () => {
  it('adds the attachment and an anonymous track record, without author ids', async () => {
    useObjectStorage();
    bucket.set('confessions/c-1', { body: PNG, type: 'image/png' });
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'u-1', telegramId: 8_000_000_001n, isBanned: false, createdAt: new Date('2026-11-01T08:00:00Z') },
      { id: 'u-2', telegramId: -5n, isBanned: true, createdAt: new Date('2026-12-01T08:00:00Z') },
    ]);
    prismaMock.confession.groupBy.mockResolvedValue([
      { authorId: 'u-1', status: 'published', _count: { _all: 2 } },
      { authorId: 'u-1', status: 'rejected', _count: { _all: 1 } },
      { authorId: 'u-1', status: 'pending', _count: { _all: 1 } },
      { authorId: 'u-2', status: 'pending', _count: { _all: 1 } },
    ]);

    const [first, second, third] = await describeQueue([
      { id: 'c-1', authorId: 'u-1', content: 'x', _count: { reports: 2 } },
      { id: 'c-2', authorId: 'u-2', content: 'y', _count: { reports: 0 } },
      { id: 'c-3', authorId: null, content: 'z', _count: { reports: 0 } },
    ]);

    expect(first).not.toHaveProperty('authorId');
    expect(first!.openReports).toBe(2);
    expect(first!.media).toMatchObject({ type: 'image', mime: 'image/png', size: PNG.length });
    expect(first!.media?.url).toContain('/confession-media/confessions/c-1?');
    expect(first!.author).toEqual({
      source: 'telegram',
      joinedAt: '2026-11-01T08:00:00.000Z',
      banned: false,
      posts: { total: 4, published: 2, rejected: 1, removed: 0, waiting: 1 },
    });
    expect(second!.author).toMatchObject({ source: 'web', banned: true, posts: { total: 1, waiting: 1 } });
    expect(second!.media).toBeNull();
    expect(third!.author).toBeNull();
    expect(JSON.stringify([first, second, third], (_key, value) => (typeof value === 'bigint' ? 'BIGINT' : value))).not.toContain('BIGINT');
  });

  it('tells admins which Telegram account sent a post, and never a web visitor', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      {
        id: 'u-1',
        telegramId: 700000001n,
        isBanned: false,
        createdAt: new Date('2026-11-01T08:00:00Z'),
        telegramUsername: 'abebe_k',
        telegramFirstName: 'Abebe',
        telegramLastName: 'Kebede',
      },
      { id: 'u-2', telegramId: -5n, isBanned: false, createdAt: new Date('2026-12-01T08:00:00Z'), telegramUsername: null, telegramFirstName: null, telegramLastName: null },
    ]);
    prismaMock.confession.groupBy.mockResolvedValue([]);
    prismaMock.$queryRaw.mockResolvedValue([
      { authorId: 'u-1', kind: 'like', count: 3 },
      { authorId: 'u-1', kind: 'haha', count: 2 },
    ]);
    const rows = [
      { id: 'c-1', authorId: 'u-1', content: 'x', _count: { reports: 0 } },
      { id: 'c-2', authorId: 'u-2', content: 'y', _count: { reports: 0 } },
    ];

    const [forAdmin, webForAdmin] = await describeQueue(rows, true);
    expect(forAdmin!.author?.identity).toEqual({ userId: 'u-1', username: 'abebe_k', name: 'Abebe Kebede', telegramId: '700000001', reactions: 5 });
    expect(webForAdmin!.author).not.toHaveProperty('identity');

    const [forModerator] = await describeQueue(rows);
    expect(forModerator!.author).not.toHaveProperty('identity');
    expect(JSON.stringify(forModerator)).not.toContain('abebe_k');
  });
});
