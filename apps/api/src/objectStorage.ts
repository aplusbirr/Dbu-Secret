import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface S3Settings {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  bucket: string;
}

export interface ObjectStore {
  client: S3Client;
  settings: S3Settings;
}

export function resolveS3Settings(): S3Settings | null {
  const env = process.env;
  const own = Boolean(env.MEDIA_S3_ENDPOINT || env.MEDIA_S3_ACCESS_KEY_ID || env.MEDIA_S3_SECRET_ACCESS_KEY);
  if (env.MEDIA_STORAGE === 'disk' || (!own && env.VERCEL)) return null;
  const endpoint = own ? env.MEDIA_S3_ENDPOINT : env.AWS_ENDPOINT_URL_S3;
  const accessKeyId = own ? env.MEDIA_S3_ACCESS_KEY_ID : env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = own ? env.MEDIA_S3_SECRET_ACCESS_KEY : env.AWS_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  const isR2 = /(?:^|\.)r2\.cloudflarestorage\.com(?:[:/]|$)/i.test(endpoint);
  const region = (own ? env.MEDIA_S3_REGION : env.AWS_REGION) || (isR2 ? 'auto' : 'us-east-2');
  const bucket = (own ? env.MEDIA_S3_BUCKET || env.MEDIA_BUCKET : env.MEDIA_BUCKET || env.MEDIA_S3_BUCKET || env.AWS_BUCKET) || 'confession-media';
  return {
    endpoint,
    accessKeyId,
    secretAccessKey,
    region,
    bucket,
  };
}

let current: (ObjectStore & { fingerprint: string }) | null = null;

export function objectStore(): ObjectStore | null {
  const settings = resolveS3Settings();
  if (!settings) return null;
  const fingerprint = [settings.endpoint, settings.region, settings.accessKeyId, settings.secretAccessKey, settings.bucket].join('\n');
  if (current?.fingerprint !== fingerprint) {
    current = {
      fingerprint,
      settings,
      client: new S3Client({
        endpoint: settings.endpoint,
        region: settings.region,
        credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
        forcePathStyle: true,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      }),
    };
  }
  return current;
}

export function resetObjectStoreCache() {
  current = null;
}

export function mediaDirectory(): string {
  return resolve(process.env.MEDIA_DIR ?? (process.env.VERCEL ? '/tmp/confession-media' : 'var/confession-media'));
}

export function isObjectMissing(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
}

const SIGNING_WINDOW_MS = 60 * 60 * 1000;

export function signedUrlForKey(store: ObjectStore, key: string): Promise<string> {
  const signingDate = new Date(Math.floor(Date.now() / SIGNING_WINDOW_MS) * SIGNING_WINDOW_MS);
  return getSignedUrl(
    store.client,
    new GetObjectCommand({ Bucket: store.settings.bucket, Key: key }),
    { expiresIn: (2 * SIGNING_WINDOW_MS) / 1000, signingDate },
  );
}

export async function saveObjectBytes(key: string, diskPath: string, mime: string, bytes: Buffer): Promise<void> {
  const store = objectStore();
  if (store) {
    await store.client.send(
      new PutObjectCommand({ Bucket: store.settings.bucket, Key: key, Body: bytes, ContentType: mime }),
    );
    return;
  }
  await mkdir(dirname(diskPath), { recursive: true, mode: 0o700 });
  const temporary = join(dirname(diskPath), `.tmp-${randomUUID()}`);
  try {
    await writeFile(temporary, Buffer.concat([Buffer.from(`${mime}\n`), bytes]), { mode: 0o600, flag: 'wx' });
    await rename(temporary, diskPath);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function removeObjectBytes(key: string, diskPath: string): Promise<void> {
  const store = objectStore();
  if (store) {
    await store.client.send(new DeleteObjectCommand({ Bucket: store.settings.bucket, Key: key }));
    return;
  }
  await rm(diskPath, { force: true });
}

export async function headDiskObject(diskPath: string): Promise<{ mime: string; size: number } | null> {
  let handle;
  try {
    handle = await open(diskPath, 'r');
    const header = Buffer.alloc(64);
    await handle.read(header, 0, header.length, 0);
    const mime = header.toString('ascii').split('\n')[0] ?? '';
    if (!mime) return null;
    const { size } = await handle.stat();
    return { mime, size: size - Buffer.byteLength(`${mime}\n`) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  } finally {
    await handle?.close();
  }
}

export async function headStoreObject(key: string): Promise<{ mime?: string; size?: number } | null> {
  const store = objectStore();
  if (!store) return null;
  try {
    const head = await store.client.send(new HeadObjectCommand({ Bucket: store.settings.bucket, Key: key }));
    return { mime: head.ContentType, size: head.ContentLength };
  } catch (error) {
    if (isObjectMissing(error)) return null;
    throw error;
  }
}

export async function readObjectBytes(key: string, diskPath: string, mime: string): Promise<Buffer | null> {
  const store = objectStore();
  if (store) {
    try {
      const object = await store.client.send(new GetObjectCommand({ Bucket: store.settings.bucket, Key: key }));
      const body = object.Body as { transformToByteArray?: () => Promise<Uint8Array> } | undefined;
      if (!body?.transformToByteArray) return null;
      return Buffer.from(await body.transformToByteArray());
    } catch (error) {
      if (isObjectMissing(error)) return null;
      throw error;
    }
  }
  try {
    const raw = await readFile(diskPath);
    return raw.subarray(Buffer.byteLength(`${mime}\n`));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function streamDiskObject(
  diskPath: string,
  mime: string,
  size: number,
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const offset = Buffer.byteLength(`${mime}\n`);
  let start = 0;
  let end = size - 1;
  const range = req.headers.range;
  reply.header('Accept-Ranges', 'bytes').header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'private, no-store').type(mime);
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
  return reply.header('Content-Length', end - start + 1).send(createReadStream(diskPath, { start: offset + start, end: offset + end }));
}
