import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { resolveS3Settings } from './objectStorage.js';
import { stripMetadata } from './stripMetadata.js';

/*
 * Attachments are kept in S3-compatible object storage (the Neon
 * "confession-media" bucket) when credentials are configured, one object per
 * confession at confessions/<confession id>. Without credentials they fall back
 * to files on disk. That suits local development but not Vercel, where /tmp
 * belongs to one function instance and disappears when it is recycled.
 */

export const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'] as const;
export type MediaMime = (typeof MEDIA_TYPES)[number];
export type MediaKind = 'image' | 'video';
export interface MediaInfo {
  type: MediaKind;
  mime: MediaMime;
  size?: number;
}
export interface StaffMedia extends MediaInfo {
  /** Short-lived direct link; absent when attachments are stored on disk. */
  url?: string;
}

const MB = 1024 * 1024;
export const MEDIA_LIMITS: Record<MediaKind, number> = { image: 10 * MB, video: 20 * MB };
const UNSUPPORTED = 'Choose a JPG, PNG, WebP, MP4 or WebM file.';
const MISMATCH = 'The file contents do not match its format. Choose another file.';

/** A problem the person attaching the file can fix. Routes answer it with a 400. */
export class MediaError extends Error {}

export function isMediaMime(value: unknown): value is MediaMime {
  return typeof value === 'string' && (MEDIA_TYPES as readonly string[]).includes(value);
}

export function mediaKind(mime: MediaMime): MediaKind {
  return mime.startsWith('image/') ? 'image' : 'video';
}

function sizeProblem(kind: MediaKind, size: number): string | null {
  if (!Number.isSafeInteger(size) || size <= 0) return 'This file is empty. Choose another file.';
  if (size > MEDIA_LIMITS[kind]) {
    return kind === 'image' ? 'Images must be 10 MB or smaller.' : 'Videos must be 20 MB or smaller.';
  }
  return null;
}

/** Compares a file's first bytes (at least 12) with the format it claims to be. */
export function signatureMatches(mime: MediaMime, bytes: Buffer): boolean {
  switch (mime) {
    case 'image/jpeg':
      return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    case 'image/png':
      return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'image/webp':
      return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    case 'image/gif':
      return bytes.toString('ascii', 0, 6) === 'GIF87a' || bytes.toString('ascii', 0, 6) === 'GIF89a';
    case 'video/mp4':
    case 'video/quicktime':
      return bytes.toString('ascii', 4, 8) === 'ftyp';
    case 'video/webm':
      return bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
    default:
      return false;
  }
}

export function decodeMedia(media: { mime: string; data: string }): { bytes: Buffer; info: MediaInfo } {
  if (!isMediaMime(media.mime)) throw new MediaError(UNSUPPORTED);
  // A plain character-class scan plus a length check. The grouped pattern used
  // before overflowed V8's regex stack on files of about 5 MB and up.
  if (media.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(media.data)) {
    throw new MediaError('The attachment could not be read.');
  }
  const bytes = Buffer.from(media.data, 'base64');
  const type = mediaKind(media.mime);
  const problem = sizeProblem(type, bytes.length);
  if (problem) throw new MediaError(problem);
  if (!signatureMatches(media.mime, bytes)) throw new MediaError(MISMATCH);
  const clean = stripMetadata(media.mime, bytes);
  return { bytes: clean, info: { type, mime: media.mime, size: clean.length } };
}

/* ---------- where attachments live ---------- */

interface S3Settings {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

interface ObjectStore {
  settings: S3Settings;
  client: S3Client;
}

/*
 * The MEDIA_S3_* names are for hosts such as Vercel, which reserve the AWS_*
 * names for their own use. Locally, the AWS_* variables that Neon writes into
 * .env work unchanged. MEDIA_STORAGE=disk forces the file fallback.
 */
let current: (ObjectStore & { fingerprint: string }) | null = null;

function objectStore(): ObjectStore | null {
  const settings = resolveS3Settings();
  if (!settings) return null;
  const fingerprint = [settings.endpoint, settings.region, settings.accessKeyId, settings.secretAccessKey, settings.bucket].join('\n');
  if (current?.fingerprint !== fingerprint) {
    infoCache.clear();
    current = {
      fingerprint,
      settings,
      client: new S3Client({
        endpoint: settings.endpoint,
        region: settings.region,
        credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
        // Neon only supports path-style addressing.
        forcePathStyle: true,
        // Recent SDKs add CRC32 checksums by default. A browser using a presigned
        // URL cannot send them, and the bucket does not need them.
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      }),
    };
  }
  return current;
}

export function mediaStorage(): 'object-storage' | 'disk' {
  return objectStore() ? 'object-storage' : 'disk';
}

function checkId(id: string) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error('Invalid media identifier');
}

function objectKey(id: string) {
  checkId(id);
  return `confessions/${id}`;
}

/* A direct upload waits here until its confession is submitted and it has been checked. */
function uploadKey(id: string) {
  checkId(id);
  return `uploads/${id}`;
}

function directory() {
  return resolve(process.env.MEDIA_DIR ?? (process.env.VERCEL ? '/tmp/confession-media' : 'var/confession-media'));
}

function filePath(id: string) {
  checkId(id);
  return join(directory(), id);
}

function isMissing(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
}

/*
 * A confession's attachment never changes once it is submitted, so details
 * read from the bucket are kept for a while; the feed and the moderation queue
 * would otherwise make one HEAD request per card on every load.
 * "No attachment" is final too: a confession is only saved after its file is
 * stored, and claimUpload checks the bucket directly instead of this cache.
 */
const infoCache = new Map<string, { value: MediaInfo | null; expires: number }>();
const FOUND_TTL_MS = 10 * 60 * 1000;
const MISSING_TTL_MS = 30 * 60 * 1000;

function remember<T extends MediaInfo | null>(id: string, value: T): T {
  if (infoCache.size >= 5000) infoCache.clear();
  infoCache.set(id, { value, expires: Date.now() + (value ? FOUND_TTL_MS : MISSING_TTL_MS) });
  return value;
}

/** Test hook: drop the cached client and attachment details. */
export function resetMediaStore() {
  current = null;
  infoCache.clear();
}

/* ---------- saving, reading, removing ---------- */

export async function saveMedia(id: string, media: ReturnType<typeof decodeMedia>) {
  const store = objectStore();
  if (store) {
    await store.client.send(
      new PutObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id), Body: media.bytes, ContentType: media.info.mime }),
    );
    remember(id, media.info);
    return;
  }
  const folder = directory();
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const temporary = filePath(`${id}-${randomUUID()}`);
  try {
    await writeFile(temporary, Buffer.concat([Buffer.from(`${media.info.mime}\n`), media.bytes]), { mode: 0o600, flag: 'wx' });
    await rename(temporary, filePath(id));
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function removeMedia(id: string) {
  const store = objectStore();
  if (store) {
    infoCache.delete(id);
    await store.client.send(new DeleteObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id) }));
    return;
  }
  await rm(filePath(id), { force: true });
}

async function diskInfo(id: string): Promise<MediaInfo | null> {
  let handle;
  try {
    handle = await open(filePath(id), 'r');
    const header = Buffer.alloc(32);
    await handle.read(header, 0, header.length, 0);
    const mime = header.toString('ascii').split('\n')[0];
    if (!isMediaMime(mime)) return null;
    const { size } = await handle.stat();
    return { type: mediaKind(mime), mime, size: size - Buffer.byteLength(`${mime}\n`) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  } finally {
    await handle?.close();
  }
}

export async function mediaInfo(id: string): Promise<MediaInfo | null> {
  const store = objectStore();
  if (!store) return diskInfo(id);
  const cached = infoCache.get(id);
  if (cached && cached.expires > Date.now()) return cached.value;
  try {
    const head = await store.client.send(new HeadObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id) }));
    const mime = head.ContentType;
    return remember(id, isMediaMime(mime) ? { type: mediaKind(mime), mime, size: head.ContentLength } : null);
  } catch (error) {
    if (isMissing(error)) return remember(id, null);
    // A storage hiccup should cost one card its attachment, not fail the whole feed.
    console.warn(`[media] could not read attachment details for ${id}: ${(error as Error).message}`);
    return null;
  }
}

/*
 * Links are signed as of the start of the current hour and last two hours, so
 * every link handed out is good for at least an hour and repeated requests
 * (the staff console polls) get the identical URL, which the browser has cached.
 */
const SIGNING_WINDOW_MS = 60 * 60 * 1000;

function signedViewUrl(store: ObjectStore, id: string): Promise<string> {
  const signingDate = new Date(Math.floor(Date.now() / SIGNING_WINDOW_MS) * SIGNING_WINDOW_MS);
  return getSignedUrl(
    store.client,
    new GetObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id) }),
    { expiresIn: (2 * SIGNING_WINDOW_MS) / 1000, signingDate },
  );
}

/** Attachment details plus a direct link for staff screens, when the bucket is in use. */
export async function mediaForStaff(id: string): Promise<StaffMedia | null> {
  const info = await mediaInfo(id);
  if (!info) return null;
  const store = objectStore();
  if (!store) return info;
  try {
    return { ...info, url: await signedViewUrl(store, id) };
  } catch (error) {
    console.warn(`[media] could not sign a link for ${id}: ${(error as Error).message}`);
    return info;
  }
}

/** An attachment's bytes, for passing the file on (to admins on Telegram, for example). Null when there is none. */
export async function readMedia(id: string): Promise<{ bytes: Buffer; info: MediaInfo } | null> {
  const info = await mediaInfo(id);
  if (!info) return null;
  const store = objectStore();
  if (store) {
    try {
      const object = await store.client.send(new GetObjectCommand({ Bucket: store.settings.bucket, Key: objectKey(id) }));
      const body = object.Body as { transformToByteArray?: () => Promise<Uint8Array> } | undefined;
      if (!body?.transformToByteArray) return null;
      return { bytes: Buffer.from(await body.transformToByteArray()), info };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }
  try {
    // A file on disk starts with its type on one line; the bytes follow.
    const raw = await readFile(filePath(id));
    return { bytes: raw.subarray(Buffer.byteLength(`${info.mime}\n`)), info };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function sendMedia(id: string, req: FastifyRequest, reply: FastifyReply) {
  const info = await mediaInfo(id);
  if (!info) return reply.code(404).send({ error: { message: 'Attachment not found.' } });

  const store = objectStore();
  if (store) {
    // The bucket serves the bytes, including Range requests for video seeking.
    const location = await signedViewUrl(store, id);
    return reply.code(302).header('Cache-Control', 'private, max-age=300').header('Location', location).send();
  }

  const offset = Buffer.byteLength(`${info.mime}\n`);
  const size = info.size ?? 0;
  let start = 0;
  let end = size - 1;
  const range = req.headers.range;
  reply.header('Accept-Ranges', 'bytes').header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'private, no-store').type(info.mime);
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return reply.code(416).header('Content-Range', `bytes */${size}`).send();
    start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start > end || start >= size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return reply.code(416).header('Content-Range', `bytes */${size}`).send();
    }
    reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  return reply.header('Content-Length', end - start + 1).send(createReadStream(filePath(id), { start: offset + start, end: offset + end }));
}

/* ---------- direct uploads from the browser ---------- */

/*
 * Vercel caps request bodies at 4.5 MB, so the mini app sends files straight
 * to the bucket with a presigned PUT and then submits the confession with the
 * upload's id and token. The token ties that id to the person who asked for it.
 */
const UPLOAD_URL_TTL_SECONDS = 15 * 60;
const UPLOAD_TOKEN_TTL_SECONDS = 60 * 60;

export interface UploadSlot {
  mode: 'direct';
  id: string;
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  token: string;
  expiresAt: string;
}

/** Checks what the client says it is about to upload. Returns a message the person can act on, or null. */
export function uploadRequestProblem(mime: unknown, size: unknown): string | null {
  if (!isMediaMime(mime)) return UNSUPPORTED;
  return sizeProblem(mediaKind(mime), typeof size === 'number' ? size : Number.NaN);
}

function uploadSignature(secret: string, id: string, owner: string, expires: number) {
  return createHmac('sha256', secret).update(`media-upload\n${id}\n${owner}\n${expires}`).digest('base64url');
}

/**
 * A presigned PUT for one attachment, signed over Content-Type and
 * Content-Length so the bucket refuses any other type or size.
 * Returns null when attachments are stored on disk (send them inline instead).
 */
export async function createUploadSlot(input: {
  owner: string;
  mime: MediaMime;
  size: number;
  secret: string;
}): Promise<UploadSlot | null> {
  const store = objectStore();
  if (!store) return null;
  const id = randomUUID();
  const url = await getSignedUrl(
    store.client,
    new PutObjectCommand({ Bucket: store.settings.bucket, Key: uploadKey(id), ContentType: input.mime, ContentLength: input.size }),
    { expiresIn: UPLOAD_URL_TTL_SECONDS, signableHeaders: new Set(['content-type', 'content-length']) },
  );
  const expires = Math.floor(Date.now() / 1000) + UPLOAD_TOKEN_TTL_SECONDS;
  return {
    mode: 'direct',
    id,
    url,
    method: 'PUT',
    headers: { 'Content-Type': input.mime },
    token: `${expires}.${uploadSignature(input.secret, id, input.owner, expires)}`,
    expiresAt: new Date(expires * 1000).toISOString(),
  };
}

export function verifyUploadToken(token: string, id: string, owner: string, secret: string, now = Date.now()): boolean {
  const [rawExpires, signature, extra] = token.split('.');
  if (!rawExpires || !signature || extra !== undefined || !/^\d{1,12}$/.test(rawExpires)) return false;
  const expires = Number(rawExpires);
  if (expires * 1000 < now) return false;
  const expected = Buffer.from(uploadSignature(secret, id, owner, expires));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

async function headIfPresent(store: ObjectStore, Key: string) {
  try {
    return await store.client.send(new HeadObjectCommand({ Bucket: store.settings.bucket, Key }));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/**
 * Confirms a direct upload arrived and is what it claims to be: an allowed
 * type, within the size limit, with matching leading bytes. Anything else is
 * deleted and reported as a MediaError.
 *
 * What passes is stored again, without its location and camera details, where
 * the upload link cannot reach it, so the file cannot be swapped afterwards.
 */
export async function claimUpload(id: string): Promise<MediaInfo> {
  const store = objectStore();
  if (!store) throw new MediaError('Attachments are unavailable right now. Remove the file or try again later.');
  const Bucket = store.settings.bucket;

  // Already at its final key when the same upload is resent, or was sent through a link from an older release.
  let source = uploadKey(id);
  let head = await headIfPresent(store, source);
  if (!head) {
    source = objectKey(id);
    head = await headIfPresent(store, source);
  }
  if (!head) throw new MediaError('The attachment did not finish uploading. Attach it again and resend.');

  const mime = head.ContentType;
  let problem: string | null = isMediaMime(mime) ? sizeProblem(mediaKind(mime), head.ContentLength ?? 0) : UNSUPPORTED;
  let bytes = Buffer.alloc(0);
  if (!problem && isMediaMime(mime)) {
    const object = await store.client.send(new GetObjectCommand({ Bucket, Key: source }));
    bytes = Buffer.from((await object.Body?.transformToByteArray()) ?? []);
    if (!signatureMatches(mime, bytes)) problem = MISMATCH;
  }
  if (problem || !isMediaMime(mime)) {
    infoCache.delete(id);
    await store.client.send(new DeleteObjectCommand({ Bucket, Key: source })).catch(() => undefined);
    throw new MediaError(problem ?? UNSUPPORTED);
  }

  const clean = stripMetadata(mime, bytes);
  if (source !== objectKey(id) || !clean.equals(bytes)) {
    await store.client.send(new PutObjectCommand({ Bucket, Key: objectKey(id), Body: clean, ContentType: mime }));
    if (source !== objectKey(id)) await store.client.send(new DeleteObjectCommand({ Bucket, Key: source }));
  }
  return remember(id, { type: mediaKind(mime), mime, size: clean.length });
}
