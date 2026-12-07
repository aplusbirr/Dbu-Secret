export const BOT_ADMINS_SETTING_ID = 'bot_admins';
export const BOT_ADMIN_MAX = 50;

export const BOT_ADMIN_ROLES = ['admin', 'moderator'] as const;
export type BotAdminRole = (typeof BOT_ADMIN_ROLES)[number];

export interface BotAdminAlerts {
  confessions: boolean;
  reports: boolean;
  commentMedia: boolean;
}

export const DEFAULT_BOT_ADMIN_ALERTS: BotAdminAlerts = {
  confessions: true,
  reports: true,
  commentMedia: true,
};

export interface BotAdminRecord {
  telegramId: string;
  label: string;
  username: string | null;
  role: BotAdminRole;
  isActive: boolean;
  alerts: BotAdminAlerts;
  addedBy: string | null;
  addedAt: string;
}

export interface BotAdminsConfig {
  admins: BotAdminRecord[];
}

export const DEFAULT_BOT_ADMINS_CONFIG: BotAdminsConfig = {
  admins: [],
};

const MAX_TELEGRAM_ID = 9223372036854775807n;

export function normalizeTelegramId(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) return null;
    return String(value);
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{1,19}$/.test(trimmed)) return null;
  try {
    const parsed = BigInt(trimmed);
    if (parsed < 1n || parsed > MAX_TELEGRAM_ID) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeTelegramUsername(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/^@+/, '');
  if (!cleaned) return null;
  if (!/^[a-zA-Z0-9_]{3,64}$/.test(cleaned)) return null;
  return cleaned;
}

export function parseEnvAdminIds(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const id = normalizeTelegramId(part);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function normalizeAlerts(raw: unknown): BotAdminAlerts {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_BOT_ADMIN_ALERTS };
  const obj = raw as Record<string, unknown>;
  return {
    confessions: obj.confessions !== false,
    reports: obj.reports !== false,
    commentMedia: obj.commentMedia !== false,
  };
}

export function parseBotAdminsConfig(raw: unknown): BotAdminsConfig {
  if (!raw || typeof raw !== 'object') return { admins: [] };
  const list = (raw as { admins?: unknown }).admins;
  if (!Array.isArray(list)) return { admins: [] };

  const seen = new Set<string>();
  const admins: BotAdminRecord[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const telegramId = normalizeTelegramId(item.telegramId);
    if (!telegramId || seen.has(telegramId)) continue;
    seen.add(telegramId);

    const role: BotAdminRole = item.role === 'admin' ? 'admin' : 'moderator';
    const rawLabel = typeof item.label === 'string' ? item.label.trim().slice(0, 64) : '';
    const username = normalizeTelegramUsername(item.username);
    const label = rawLabel || (username ? `@${username}` : `Admin ${telegramId}`);
    const addedBy = typeof item.addedBy === 'string' && item.addedBy.trim()
      ? item.addedBy.trim().slice(0, 64)
      : null;
    const addedAt = typeof item.addedAt === 'string' && !Number.isNaN(Date.parse(item.addedAt))
      ? item.addedAt
      : new Date(0).toISOString();

    admins.push({
      telegramId,
      label,
      username,
      role,
      isActive: item.isActive !== false,
      alerts: normalizeAlerts(item.alerts),
      addedBy,
      addedAt,
    });
    if (admins.length >= BOT_ADMIN_MAX) break;
  }
  return { admins };
}

export interface BotAdminInputValidation {
  ok: true;
  value: {
    telegramId: string;
    label: string;
    username: string | null;
    role: BotAdminRole;
    isActive: boolean;
    alerts: BotAdminAlerts;
  };
}

export interface BotAdminInputError {
  ok: false;
  message: string;
}

export function validateBotAdminInput(raw: unknown): BotAdminInputValidation | BotAdminInputError {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, message: 'Provide the bot admin details.' };
  }
  const input = raw as Record<string, unknown>;
  const telegramId = normalizeTelegramId(input.telegramId);
  if (!telegramId) {
    return { ok: false, message: 'Enter a valid numeric Telegram ID.' };
  }
  const username = input.username === undefined || input.username === null || input.username === ''
    ? null
    : normalizeTelegramUsername(input.username);
  if (input.username !== undefined && input.username !== null && input.username !== '' && !username) {
    return { ok: false, message: 'Enter a valid Telegram @username (3–64 letters, numbers, or underscores).' };
  }

  const rawLabel = typeof input.label === 'string' ? input.label.trim() : '';
  if (rawLabel.length > 64) {
    return { ok: false, message: 'Display label must be 64 characters or fewer.' };
  }
  const label = rawLabel || (username ? `@${username}` : `Admin ${telegramId}`);

  const roleValue = input.role ?? 'moderator';
  if (roleValue !== 'admin' && roleValue !== 'moderator') {
    return { ok: false, message: 'Role must be admin or moderator.' };
  }

  return {
    ok: true,
    value: {
      telegramId,
      label,
      username,
      role: roleValue,
      isActive: input.isActive !== false,
      alerts: normalizeAlerts(input.alerts),
    },
  };
}

export type BotAlertKind = keyof BotAdminAlerts;

/**
 * Returns the deduplicated list of Telegram chat IDs that should receive a given bot alert,
 * combining root env admins with active database bot admins who have that alert enabled.
 */
export function resolveBotAlertRecipients(
  envAdminIds: readonly string[],
  config: BotAdminsConfig,
  alertKind?: BotAlertKind,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of envAdminIds) {
    const id = normalizeTelegramId(raw);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }

  for (const admin of config.admins) {
    if (!admin.isActive) continue;
    if (alertKind && !admin.alerts[alertKind]) continue;
    if (!seen.has(admin.telegramId)) {
      seen.add(admin.telegramId);
      out.push(admin.telegramId);
    }
  }

  return out;
}

export type ResolvedBotStaffRole = 'root' | BotAdminRole;

export function resolveBotStaffAccess(
  telegramId: string | number | bigint | undefined | null,
  envAdminIds: readonly string[],
  config: BotAdminsConfig,
): { isStaff: boolean; role: ResolvedBotStaffRole | null; record: BotAdminRecord | null } {
  const normalized = typeof telegramId === 'bigint'
    ? normalizeTelegramId(telegramId.toString())
    : normalizeTelegramId(telegramId);
  if (!normalized) return { isStaff: false, role: null, record: null };

  for (const raw of envAdminIds) {
    if (normalizeTelegramId(raw) === normalized) {
      return { isStaff: true, role: 'root', record: null };
    }
  }

  const record = config.admins.find((entry) => entry.telegramId === normalized) ?? null;
  if (!record || !record.isActive) {
    return { isStaff: false, role: null, record };
  }

  return { isStaff: true, role: record.role, record };
}
