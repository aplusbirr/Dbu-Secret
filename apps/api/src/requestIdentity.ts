import { createHash } from 'node:crypto';
import { env } from './env.js';
import { verifyInitData, type TelegramIdentity } from './telegramAuth.js';

const ANON_MIN = 8;
const ANON_MAX = 128;

/**
 * Resolves the caller identity from Telegram signed `initData` or a browser anonymous ID.
 * If an invalid `X-Telegram-Init-Data` header is explicitly sent, rejects rather than silently downgrading.
 */
export function identityFrom(req: { headers: Record<string, unknown> }): TelegramIdentity | null {
  const raw = req.headers['x-telegram-init-data'];
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return verifyInitData(raw, env.TELEGRAM_BOT_TOKEN);
  }
  const anonymous = req.headers['x-anonymous-id'];
  if (typeof anonymous !== 'string') return null;
  const trimmed = anonymous.trim();
  if (trimmed.length < ANON_MIN || trimmed.length > ANON_MAX) return null;
  const hash = createHash('sha256').update(trimmed).digest('hex').slice(0, 15);
  return { telegramId: -BigInt(`0x${hash}`), language: 'en', isTelegram: false };
}
