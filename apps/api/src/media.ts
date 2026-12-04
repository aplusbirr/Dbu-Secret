import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { resolve, join } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';

const directory = resolve(process.env.MEDIA_DIR ?? (process.env.VERCEL ? '/tmp/confession-media' : 'var/confession-media'));
const types = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'] as const;
type MediaType = typeof types[number];
export interface MediaInfo { type: 'image' | 'video'; mime: MediaType }

function filePath(id: string) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error('Invalid media identifier');
  return join(directory, id);
}

export function decodeMedia(media: { mime: string; data: string }): { bytes: Buffer; info: MediaInfo } {
  if (!types.includes(media.mime as MediaType)) throw new Error('Choose a JPG, PNG, WebP, MP4 or WebM file.');
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(media.data)) throw new Error('The attachment could not be read.');
  const bytes = Buffer.from(media.data, 'base64');
  const type = media.mime.startsWith('image/') ? 'image' : 'video';
  if (!bytes.length || bytes.length > (type === 'image' ? 10 : 20) * 1024 * 1024) throw new Error(type === 'image' ? 'Images must be 10 MB or smaller.' : 'Videos must be 20 MB or smaller.');
  const signature = media.mime === 'image/jpeg' ? bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
    : media.mime === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : media.mime === 'image/webp' ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
    : media.mime === 'video/mp4' ? bytes.toString('ascii', 4, 8) === 'ftyp'
    : bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
  if (!signature) throw new Error('The file contents do not match its format. Choose another file.');
  return { bytes, info: { type, mime: media.mime as MediaType } };
}

export async function saveMedia(id: string, media: ReturnType<typeof decodeMedia>) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = filePath(`${id}-${randomUUID()}`);
  try {
    await writeFile(temporary, Buffer.concat([Buffer.from(`${media.info.mime}\n`), media.bytes]), { mode: 0o600, flag: 'wx' });
    await rename(temporary, filePath(id));
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function removeMedia(id: string) { await rm(filePath(id), { force: true }); }

export async function mediaInfo(id: string): Promise<MediaInfo | null> {
  const { open } = await import('node:fs/promises');
  let handle;
  try {
    handle = await open(filePath(id), 'r');
    const header = Buffer.alloc(32);
    await handle.read(header, 0, header.length, 0);
    const mime = header.toString('ascii').split('\n')[0] as MediaType;
    return types.includes(mime) ? { mime, type: mime.startsWith('image/') ? 'image' : 'video' } : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  } finally { await handle?.close(); }
}

export async function sendMedia(id: string, req: FastifyRequest, reply: FastifyReply) {
  const info = await mediaInfo(id);
  if (!info) return reply.code(404).send({ error: { message: 'Attachment not found.' } });
  const offset = Buffer.byteLength(`${info.mime}\n`);
  const size = (await stat(filePath(id))).size - offset;
  let start = 0;
  let end = size - 1;
  const range = req.headers.range;
  reply.header('Accept-Ranges', 'bytes').header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'private, no-store').type(info.mime);
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return reply.code(416).header('Content-Range', `bytes */${size}`).send();
    start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start > end || start >= size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return reply.code(416).header('Content-Range', `bytes */${size}`).send();
    reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  return reply.header('Content-Length', end - start + 1).send(createReadStream(filePath(id), { start: offset + start, end: offset + end }));
}
