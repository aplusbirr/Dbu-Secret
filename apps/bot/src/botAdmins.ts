import { prisma, type Prisma } from '@dbu/database';
import {
  BOT_ADMINS_SETTING_ID,
  DEFAULT_BOT_ADMINS_CONFIG,
  parseBotAdminsConfig,
  parseEnvAdminIds,
  resolveBotStaffAccess,
  type BotAdminsConfig,
  type BotAdminRole,
} from '@dbu/shared';

const BOT_ADMINS_LOCK = 0x444255424f544144n;

export interface AdminInvitePayload {
  role: BotAdminRole;
  label?: string | null;
  createdBy?: string | null;
  createdByTelegramId?: string | null;
  createdAt: string;
}

export function envAdminTelegramIds(): string[] {
  return parseEnvAdminIds(process.env.ADMIN_TELEGRAM_IDS ?? process.env.VITE_ADMIN_IDS);
}

export async function readBotAdmins(
  client: { $queryRaw?: typeof prisma.$queryRaw } = prisma,
): Promise<BotAdminsConfig> {
  try {
    if (typeof client?.$queryRaw !== 'function') return { ...DEFAULT_BOT_ADMINS_CONFIG, admins: [] };
    const rows = await client.$queryRaw<Array<{ config: unknown }>>`
      SELECT config FROM bot_menu_settings WHERE id = ${BOT_ADMINS_SETTING_ID} LIMIT 1
    `;
    return parseBotAdminsConfig(rows?.[0]?.config);
  } catch (error) {
    console.warn(`[bot] Could not read bot_admins setting: ${(error as Error).message}`);
    return { ...DEFAULT_BOT_ADMINS_CONFIG, admins: [] };
  }
}

export async function mutateBotAdmins<T>(
  work: (current: BotAdminsConfig) => Promise<{ next?: BotAdminsConfig; auditAction?: string; auditEntityId?: string; result: T }>
    | { next?: BotAdminsConfig; auditAction?: string; auditEntityId?: string; result: T },
): Promise<T> {
  const run = async (tx: Prisma.TransactionClient | typeof prisma): Promise<T> => {
    if (typeof tx.$executeRaw === 'function') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOT_ADMINS_LOCK})`;
    }
    const current = await readBotAdmins(tx);
    const outcome = await work(current);
    if (outcome.next && typeof tx.$executeRaw === 'function') {
      await tx.$executeRaw`
        INSERT INTO bot_menu_settings (id, config, updated_at)
        VALUES (${BOT_ADMINS_SETTING_ID}, ${JSON.stringify(outcome.next)}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE
        SET config = EXCLUDED.config, updated_at = NOW()
      `;
    }
    if (outcome.auditAction && typeof (tx as typeof prisma).auditLog?.create === 'function') {
      await (tx as typeof prisma).auditLog.create({
        data: {
          action: outcome.auditAction,
          entity: 'bot_admin',
          entityId: outcome.auditEntityId ?? null,
        },
      }).catch(() => undefined);
    }
    return outcome.result;
  };

  if (typeof prisma.$transaction === 'function') {
    return prisma.$transaction((tx) => run(tx));
  }
  return run(prisma);
}

export async function getBotStaffAccess(telegramId: string | number | bigint | undefined | null) {
  const envIds = envAdminTelegramIds();
  const config = await readBotAdmins();
  return {
    ...resolveBotStaffAccess(telegramId, envIds, config),
    envIds,
    config,
  };
}
