import { Prisma, prisma } from '@dbu/database';
import {
  BOT_ADMINS_SETTING_ID,
  DEFAULT_BOT_ADMINS_CONFIG,
  parseBotAdminsConfig,
  resolveBotAlertRecipients,
  resolveBotStaffAccess,
  type BotAdminsConfig,
  type BotAlertKind,
} from '@dbu/shared';
import { env } from './env.js';

const BOT_ADMINS_LOCK = 0x444255424f544144n;

type RawQueryable = { $queryRaw?: typeof prisma.$queryRaw };

export async function readBotAdminsConfig(client: RawQueryable = prisma): Promise<BotAdminsConfig> {
  try {
    if (typeof client?.$queryRaw !== 'function') return { ...DEFAULT_BOT_ADMINS_CONFIG, admins: [] };
    const rows = await client.$queryRaw<Array<{ config: unknown }>>`
      SELECT config FROM bot_menu_settings WHERE id = ${BOT_ADMINS_SETTING_ID} LIMIT 1
    `;
    return parseBotAdminsConfig(rows?.[0]?.config);
  } catch (error) {
    console.warn(`[botAdmins] Could not read bot_admins setting: ${(error as Error).message}`);
    return { ...DEFAULT_BOT_ADMINS_CONFIG, admins: [] };
  }
}

export async function writeBotAdminsConfig(tx: Prisma.TransactionClient, config: BotAdminsConfig): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO bot_menu_settings (id, config, updated_at)
    VALUES (${BOT_ADMINS_SETTING_ID}, ${JSON.stringify(config)}::jsonb, NOW())
    ON CONFLICT (id) DO UPDATE
    SET config = EXCLUDED.config, updated_at = NOW()
  `;
}

export async function withBotAdminsLock<T>(
  work: (tx: Prisma.TransactionClient, current: BotAdminsConfig) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    if (typeof tx.$executeRaw === 'function') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOT_ADMINS_LOCK})`;
    }
    const current = await readBotAdminsConfig(tx);
    return work(tx, current);
  });
}

export async function botAlertRecipients(alertKind?: BotAlertKind): Promise<string[]> {
  const config = await readBotAdminsConfig();
  return resolveBotAlertRecipients(env.ADMIN_TELEGRAM_IDS ?? [], config, alertKind);
}

export async function botStaffAccessFor(telegramId: string | number | bigint | undefined | null) {
  const config = await readBotAdminsConfig();
  return resolveBotStaffAccess(telegramId, env.ADMIN_TELEGRAM_IDS ?? [], config);
}

/** Bot moderators, who help review but are not shown who sent anything. */
export async function botModeratorIds(): Promise<Set<string>> {
  const config = await readBotAdminsConfig();
  const roots = new Set(env.ADMIN_TELEGRAM_IDS ?? []);
  return new Set(
    config.admins.filter((admin) => admin.role === 'moderator' && !roots.has(admin.telegramId)).map((admin) => admin.telegramId),
  );
}

/** Whether a Telegram ID belongs to a hidden root bot owner from ADMIN_TELEGRAM_IDS. */
export function isBotOwnerTelegramId(telegramId: bigint | string | number | null | undefined): boolean {
  if (telegramId === null || telegramId === undefined) return false;
  const raw = String(telegramId).trim();
  if (!raw) return false;
  return (env.ADMIN_TELEGRAM_IDS ?? []).includes(raw);
}

/** Positive BigInt IDs for configured root bot owners, used to exclude them from user/admin listings. */
export function botOwnerBigInts(): bigint[] {
  const out: bigint[] = [];
  for (const id of env.ADMIN_TELEGRAM_IDS ?? []) {
    if (!/^\d{1,19}$/.test(id)) continue;
    const parsed = BigInt(id);
    if (parsed > 0n) out.push(parsed);
  }
  return out;
}
