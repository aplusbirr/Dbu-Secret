import { env } from './env.js';
import type { MediaMime } from './media.js';
import type { CommentMediaMime } from './commentMedia.js';

/*
 * Calls to Telegram's Bot API shared by the admin alerts and the student
 * notifications: one call that never throws, and an attachment that is
 * uploaded once and then sent again from Telegram's own copy.
 */

const BOT_API = 'https://api.telegram.org';

export type TelegramAnswer = {
  ok: boolean;
  result?: Record<string, unknown>;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
};

/** The longest pause Telegram may ask for (in seconds) that is still worth waiting for. */
const MAX_RETRY_AFTER_S = 10;

export type InlineKeyboard = { inline_keyboard: ReadonlyArray<ReadonlyArray<object>> };

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** What Telegram counts against its limits: the text without tags, with entities decoded. */
export function visibleLength(html: string): number {
  return html.replace(/<[^>]*>/g, '').replace(/&(?:lt|gt|amp|quot);/g, '_').length;
}

async function callOnce(
  method: string,
  body: Record<string, unknown> | FormData,
  timeoutMs: number,
  logTag: string,
): Promise<TelegramAnswer> {
  try {
    const response = await fetch(`${BOT_API}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      ...(body instanceof FormData
        ? { body }
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const answer = (await response.json().catch(() => null)) as TelegramAnswer | null;
    if (answer?.ok) return answer;
    console.warn(`[${logTag}] Telegram refused ${method} (${response.status}): ${answer?.description ?? 'no details'}`);
    return {
      ok: false,
      description: answer?.description,
      error_code: answer?.error_code ?? response.status,
      parameters: answer?.parameters,
    };
  } catch (error) {
    console.warn(`[${logTag}] Could not call ${method}: ${(error as Error).message}`);
    return { ok: false };
  }
}

/**
 * One Bot API call. Never throws: a notification must not break whatever triggered it.
 * When Telegram asks a busy bot to slow down, it waits as long as asked and tries once more.
 */
export async function callTelegram(
  method: string,
  body: Record<string, unknown> | FormData,
  timeoutMs: number,
  logTag: string,
): Promise<TelegramAnswer> {
  const answer = await callOnce(method, body, timeoutMs, logTag);
  const wait = answer.parameters?.retry_after;
  if (answer.error_code !== 429 || wait === undefined || wait > MAX_RETRY_AFTER_S) return answer;
  await new Promise((resolve) => setTimeout(resolve, wait * 1000));
  return callOnce(method, body, timeoutMs, logTag);
}

/** True when Telegram refused because of the person (they blocked the bot or left Telegram), not the content. */
export function refusedByChat(answer: TelegramAnswer): boolean {
  return answer.error_code === 403 || /chat not found|PEER_ID_INVALID/i.test(answer.description ?? '');
}

type AnyMime = MediaMime | CommentMediaMime;

const EXTENSIONS: Record<AnyMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
};

type UploadMethod = { method: 'sendPhoto' | 'sendVideo' | 'sendAnimation' | 'sendVoice' | 'sendDocument'; field: string };

const AS_DOCUMENT: UploadMethod = { method: 'sendDocument', field: 'document' };

function preferredMethod(mime: AnyMime): UploadMethod {
  if (mime === 'image/gif') return { method: 'sendAnimation', field: 'animation' };
  if (mime.startsWith('image/')) return { method: 'sendPhoto', field: 'photo' };
  if (mime === 'audio/ogg' || mime === 'audio/mp4') return { method: 'sendVoice', field: 'voice' };
  if (mime === 'audio/webm' || mime === 'video/webm') return AS_DOCUMENT;
  return { method: 'sendVideo', field: 'video' };
}

function fileIdOf(result: Record<string, unknown> | undefined): string | null {
  const sizes = result?.photo as Array<{ file_id?: string }> | undefined;
  const single = (key: string) => (result?.[key] as { file_id?: string } | undefined)?.file_id;
  return sizes?.at(-1)?.file_id ?? single('video') ?? single('animation') ?? single('voice') ?? single('document') ?? null;
}

/**
 * "chat-refused": this person can't get messages. "not-sent": Telegram was busy or unreachable for this send.
 * "file-refused": Telegram won't take the file at all.
 */
export type AttachmentResult = 'sent' | 'chat-refused' | 'not-sent' | 'file-refused';

/** One attachment sent to many chats: it is uploaded once, then sent from Telegram's copy. */
export class ReusableAttachment {
  private readonly file: { bytes: Buffer; info: { mime: AnyMime; seconds?: number } };
  private readonly fileName: string;
  private readonly logTag: string;
  private copy: { via: UploadMethod; fileId: string } | null = null;

  /** `name` is the file name people see, without the extension. */
  constructor(file: { bytes: Buffer; info: { mime: AnyMime; seconds?: number } }, name: string, logTag: string) {
    this.file = file;
    this.fileName = `${name}.${EXTENSIONS[file.info.mime] ?? 'bin'}`;
    this.logTag = logTag;
  }

  /** True once Telegram holds a copy, so further sends don't upload the file again. */
  get uploaded(): boolean {
    return this.copy !== null;
  }

  async send(chatId: string, caption: string, keyboard: InlineKeyboard | null): Promise<AttachmentResult> {
    if (this.copy) {
      const { via, fileId } = this.copy;
      const answer = await callTelegram(
        via.method,
        { chat_id: chatId, [via.field]: fileId, caption, parse_mode: 'HTML', ...(keyboard ? { reply_markup: keyboard } : {}) },
        15_000,
        this.logTag,
      );
      if (answer.ok) return 'sent';
      if (refusedByChat(answer)) return 'chat-refused';
      // Only a rejected copy is worth uploading again; a busy or unreachable Telegram is not.
      if (answer.error_code !== 400) return 'not-sent';
    }
    const preferred = preferredMethod(this.file.info.mime);
    for (const via of preferred === AS_DOCUMENT ? [AS_DOCUMENT] : [preferred, AS_DOCUMENT]) {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append(via.field, new Blob([new Uint8Array(this.file.bytes)], { type: this.file.info.mime }), this.fileName);
      form.append('caption', caption);
      form.append('parse_mode', 'HTML');
      if (keyboard) form.append('reply_markup', JSON.stringify(keyboard));
      if (via.method === 'sendVideo') form.append('supports_streaming', 'true');
      if (via.method === 'sendVoice' && this.file.info.seconds) form.append('duration', String(this.file.info.seconds));
      const answer = await callTelegram(via.method, form, 60_000, this.logTag);
      if (answer.ok) {
        const fileId = fileIdOf(answer.result);
        if (fileId) this.copy = { via, fileId };
        return 'sent';
      }
      // Sending it as a file can't help someone who blocked the bot.
      if (refusedByChat(answer)) return 'chat-refused';
    }
    return 'file-refused';
  }
}
