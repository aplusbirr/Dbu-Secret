import { env } from './env.js';

/**
 * What Telegram tells the bot about an account, fetched when an admin asks and
 * audit-logged by the caller. The caller keeps the name and username; the bio
 * and photo are never stored.
 */
export type TelegramAccountLookup =
  | {
      telegramId: string;
      reachable: true;
      firstName: string;
      lastName: string | null;
      username: string | null;
      bio: string | null;
      /** The small profile photo as a data URL, so the bot token never reaches the browser. */
      photo: string | null;
    }
  | {
      telegramId: string;
      reachable: false;
      /**
       * not_started: Telegram only describes people who have started the bot.
       * blocked: the person blocked the bot. deleted: the account was deleted.
       * unavailable: Telegram could not be asked (no token, timeout, outage).
       */
      reason: 'not_started' | 'blocked' | 'deleted' | 'unavailable';
    };

const CHAT_TIMEOUT_MS = 4000;
const PHOTO_TIMEOUT_MS = 4000;
const MAX_PHOTO_BYTES = 200 * 1024;

type BotApiResult<T> = { ok: true; result: T } | { ok: false; code: number; description: string };

interface ChatInfo {
  type: string;
  first_name?: string;
  last_name?: string;
  username?: string;
  bio?: string;
  photo?: { small_file_id?: string };
}

async function botApi<T>(method: string, params: Record<string, unknown>, signal: AbortSignal): Promise<BotApiResult<T>> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
      signal,
    });
    const body = (await res.json().catch(() => null)) as
      | { ok?: boolean; result?: T; error_code?: number; description?: string }
      | null;
    if (body?.ok && body.result !== undefined) return { ok: true, result: body.result };
    return { ok: false, code: body?.error_code ?? res.status, description: body?.description ?? '' };
  } catch {
    // A network error can carry the request URL, which contains the token, so none of it is passed on.
    return { ok: false, code: 0, description: '' };
  }
}

function imageType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  const riff = String.fromCharCode(...bytes.subarray(0, 4));
  const webp = String.fromCharCode(...bytes.subarray(8, 12));
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  return null;
}

/** Downloads the small profile photo through the bot. Any failure just means no photo. */
async function profilePhoto(fileId: string): Promise<string | null> {
  const signal = AbortSignal.timeout(PHOTO_TIMEOUT_MS);
  const file = await botApi<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId }, signal);
  if (!file.ok || !file.result.file_path) return null;
  if (file.result.file_size && file.result.file_size > MAX_PHOTO_BYTES) return null;
  try {
    const res = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${file.result.file_path}`, { signal });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) return null;
    const type = imageType(bytes);
    return type ? `data:${type};base64,${Buffer.from(bytes).toString('base64')}` : null;
  } catch {
    return null;
  }
}

function unreachableReason(code: number, description: string): 'not_started' | 'blocked' | 'deleted' | 'unavailable' {
  const text = description.toLowerCase();
  if (text.includes('deactivated')) return 'deleted';
  if (text.includes('blocked')) return 'blocked';
  if (code === 400 && text.includes('chat not found')) return 'not_started';
  if (text.includes("can't initiate")) return 'not_started';
  return 'unavailable';
}

/** Asks Telegram, through the bot, who is behind a verified Telegram account. */
export async function lookupTelegramAccount(telegramId: bigint): Promise<TelegramAccountLookup> {
  const id = String(telegramId);
  if (!env.TELEGRAM_BOT_TOKEN) return { telegramId: id, reachable: false, reason: 'unavailable' };

  const chat = await botApi<ChatInfo>('getChat', { chat_id: id }, AbortSignal.timeout(CHAT_TIMEOUT_MS));
  if (!chat.ok) return { telegramId: id, reachable: false, reason: unreachableReason(chat.code, chat.description) };
  if (chat.result.type !== 'private') return { telegramId: id, reachable: false, reason: 'unavailable' };

  const photoId = chat.result.photo?.small_file_id;
  return {
    telegramId: id,
    reachable: true,
    firstName: chat.result.first_name ?? '',
    lastName: chat.result.last_name || null,
    username: chat.result.username || null,
    bio: chat.result.bio || null,
    photo: photoId ? await profilePhoto(photoId) : null,
  };
}

export type TelegramDelivery =
  | { delivered: true }
  | { delivered: false; reason: 'not_started' | 'blocked' | 'deleted' | 'unavailable' };

const SEND_TIMEOUT_MS = 6000;
export const STAFF_MESSAGE_MAX = 1000;

const MESSAGE_HEADER = {
  en: '📩 Message from the DBU Secret team',
  am: '📩 ከDBU Secret ቡድን የተላከ መልእክት',
};

/**
 * Sends a staff message to one person through the bot, as plain text under a
 * header saying who it is from. Telegram only lets a bot write to people who
 * have started it.
 */
export async function sendStaffMessage(telegramId: bigint, text: string, lang: string): Promise<TelegramDelivery> {
  if (!env.TELEGRAM_BOT_TOKEN) return { delivered: false, reason: 'unavailable' };
  const header = lang === 'am' ? MESSAGE_HEADER.am : MESSAGE_HEADER.en;
  const sent = await botApi<{ message_id: number }>(
    'sendMessage',
    { chat_id: String(telegramId), text: `${header}\n\n${text}`, link_preview_options: { is_disabled: true } },
    AbortSignal.timeout(SEND_TIMEOUT_MS),
  );
  if (sent.ok) return { delivered: true };
  return { delivered: false, reason: unreachableReason(sent.code, sent.description) };
}
