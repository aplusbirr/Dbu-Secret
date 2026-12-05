import { createHmac, timingSafeEqual } from 'node:crypto';

/** Who a Telegram account is, as Telegram signed it. Admins see it; nobody else does. */
export interface TelegramProfile {
  username: string | null;
  firstName: string | null;
  lastName: string | null;
}

export interface TelegramIdentity {
  telegramId: bigint;
  language: 'en' | 'am';
  isTelegram: boolean;
  /** Only for verified Telegram accounts. */
  profile?: TelegramProfile;
}

interface InitDataUser {
  id: number;
  language_code?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

function profileText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().slice(0, 64);
  return text || null;
}

/**
 * The user-row columns that record who a verified Telegram account is, for an
 * upsert's create and update. Empty for web visitors, so nothing is overwritten.
 */
export function telegramProfileData(identity: { telegramId: bigint; profile?: TelegramProfile }) {
  if (!identity.profile) return {};
  return {
    telegramUsername: identity.profile.username,
    telegramFirstName: identity.profile.firstName,
    telegramLastName: identity.profile.lastName,
  };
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
    profile: {
      // The console builds t.me links from it, so only Telegram's own username format is kept.
      username: typeof user.username === 'string' && /^[A-Za-z0-9_]{4,32}$/.test(user.username) ? user.username : null,
      firstName: profileText(user.first_name),
      lastName: profileText(user.last_name),
    },
  };
}
