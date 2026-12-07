import { join } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { COMMENT_MEDIA_MIMES, COMMENT_PHOTO_MIMES, stripMimeParams } from '@dbu/validation';
import {
  headDiskObject,
  headStoreObject,
  mediaDirectory,
  objectStore,
  readObjectBytes,
  removeObjectBytes,
  saveObjectBytes,
  signedUrlForKey,
  streamDiskObject,
} from './objectStorage.js';
import { stripMetadata } from './stripMetadata.js';

export type CommentMediaMime = (typeof COMMENT_MEDIA_MIMES)[number];
export type CommentMediaKind = 'photo' | 'voice';

export interface CommentMediaInfo {
  kind: CommentMediaKind;
  mime: CommentMediaMime;
  size: number;
  seconds?: number;
}

const MB = 1024 * 1024;
export const COMMENT_MEDIA_LIMITS: Record<CommentMediaKind, number> = {
  photo: 3 * MB,
  voice: 2 * MB,
};

const UNSUPPORTED = 'Attach a JPG, PNG, WebP photo or WebM, OGG, MP4 voice note.';
const MISMATCH = 'The attachment contents do not match its format. Choose another file.';

export class CommentMediaError extends Error {}

export function isCommentMediaMime(value: unknown): value is CommentMediaMime {
  return typeof value === 'string' && (COMMENT_MEDIA_MIMES as readonly string[]).includes(value);
}

export function commentMediaKind(mime: CommentMediaMime): CommentMediaKind {
  return (COMMENT_PHOTO_MIMES as readonly string[]).includes(mime) ? 'photo' : 'voice';
}

function checkCommentId(id: string) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error('Invalid comment media identifier');
}

function commentObjectKey(id: string) {
  checkCommentId(id);
  return `comments/${id}`;
}

function commentFilePath(id: string) {
  checkCommentId(id);
  return join(mediaDirectory(), 'comments', id);
}

export function commentSignatureMatches(mime: CommentMediaMime, bytes: Buffer): boolean {
  if (bytes.length < 12) return false;
  switch (mime) {
    case 'image/jpeg':
      return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    case 'image/png':
      return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'image/webp':
      return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    case 'audio/webm':
      return bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
    case 'audio/ogg':
      return bytes.toString('ascii', 0, 4) === 'OggS';
    case 'audio/mp4':
      return bytes.toString('ascii', 4, 8) === 'ftyp';
    default:
      return false;
  }
}

export function decodeCommentMedia(input: { mime: string; data: string; seconds?: number }): {
  bytes: Buffer;
  info: CommentMediaInfo;
} {
  const mime = stripMimeParams(input.mime);
  if (!isCommentMediaMime(mime)) throw new CommentMediaError(UNSUPPORTED);
  if (input.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) {
    throw new CommentMediaError('The attachment could not be read.');
  }
  const bytes = Buffer.from(input.data, 'base64');
  const kind = commentMediaKind(mime);
  if (bytes.length <= 0) throw new CommentMediaError('This file is empty. Choose another file.');
  if (bytes.length > COMMENT_MEDIA_LIMITS[kind]) {
    throw new CommentMediaError(kind === 'photo' ? 'Photos must be 3 MB or smaller.' : 'Voice notes must be 2 MB or smaller.');
  }
  if (!commentSignatureMatches(mime, bytes)) throw new CommentMediaError(MISMATCH);
  const seconds = kind === 'voice' && typeof input.seconds === 'number'
    ? Math.max(1, Math.min(60, Math.round(input.seconds)))
    : undefined;
  const clean = stripMetadata(mime, bytes);
  return { bytes: clean, info: { kind, mime, size: clean.length, seconds } };
}

export async function saveCommentMedia(id: string, media: ReturnType<typeof decodeCommentMedia>) {
  await saveObjectBytes(commentObjectKey(id), commentFilePath(id), media.info.mime, media.bytes);
}

export async function removeCommentMedia(id: string) {
  await removeObjectBytes(commentObjectKey(id), commentFilePath(id));
}

export async function commentMediaInfo(id: string): Promise<CommentMediaInfo | null> {
  const store = objectStore();
  if (!store) {
    const disk = await headDiskObject(commentFilePath(id));
    if (!disk || !isCommentMediaMime(disk.mime)) return null;
    return { kind: commentMediaKind(disk.mime), mime: disk.mime, size: disk.size };
  }
  try {
    const head = await headStoreObject(commentObjectKey(id));
    if (!head || !isCommentMediaMime(head.mime)) return null;
    return { kind: commentMediaKind(head.mime), mime: head.mime, size: head.size ?? 0 };
  } catch (error) {
    console.warn(`[commentMedia] could not read attachment details for ${id}: ${(error as Error).message}`);
    return null;
  }
}

export async function commentMediaLink(id: string): Promise<string | undefined> {
  const store = objectStore();
  if (!store) return undefined;
  try {
    return await signedUrlForKey(store, commentObjectKey(id));
  } catch (error) {
    console.warn(`[commentMedia] could not sign link for ${id}: ${(error as Error).message}`);
    return undefined;
  }
}

export async function readCommentMedia(id: string): Promise<{ bytes: Buffer; info: CommentMediaInfo } | null> {
  const info = await commentMediaInfo(id);
  if (!info) return null;
  const bytes = await readObjectBytes(commentObjectKey(id), commentFilePath(id), info.mime);
  if (!bytes) return null;
  return { bytes, info };
}

export async function sendCommentMedia(id: string, req: FastifyRequest, reply: FastifyReply) {
  const info = await commentMediaInfo(id);
  if (!info) return reply.code(404).send({ error: { message: 'Attachment not found.' } });
  const store = objectStore();
  if (store) {
    const location = await signedUrlForKey(store, commentObjectKey(id));
    return reply.code(302).header('Cache-Control', 'private, max-age=300').header('Location', location).send();
  }
  return streamDiskObject(commentFilePath(id), info.mime, info.size, req, reply);
}
