import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TelegramIdentity {
  telegramId: bigint;
  language: 'en' | 'am';
  isTelegram: boolean;
}

interface InitDataUser {
  id: number;
  language_code?: string;
}

function parseInitData(initData: string): Map<string, string> {
  const params = new Map<string, string>();
  for (const part of initData.split('&')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    params.set(part.slice(0, idx), decodeURIComponent(part.slice(idx + 1)));
  }
  return params;
}

/**
 * Verifies Telegram WebApp initData per
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyInitData(initData: string, botToken: string, maxAgeSeconds = 86400): TelegramIdentity | null {
  if (!initData || !botToken) return null;
  const params = parseInitData(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  const authDate = Number(params.get('auth_date') ?? 0);
  const now = Date.now() / 1000;
  if (!authDate || authDate > now + 300 || now - authDate > maxAgeSeconds) return null;

  const rawUser = params.get('user');
  if (!rawUser) return null;
  let user: InitDataUser;
  try {
    user = JSON.parse(rawUser) as InitDataUser;
  } catch {
    return null;
  }
  if (!user.id) return null;

  return {
    telegramId: BigInt(user.id),
    language: user.language_code === 'am' ? 'am' : 'en',
    isTelegram: true,
  };
}
