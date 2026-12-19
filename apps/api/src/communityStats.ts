import { prisma, Prisma } from '@dbu/database';

export const COMMUNITY_STATS_SETTING_ID = 'community_stats';

export interface CommunityStats {
  enabled: boolean;
  count: number;
}

export const DEFAULT_COMMUNITY_STATS: CommunityStats = { enabled: true, count: 0 };

export function parseCommunityStats(raw: unknown): CommunityStats {
  if (raw === undefined || raw === null) return { ...DEFAULT_COMMUNITY_STATS };
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const count = typeof value.count === 'number' && Number.isSafeInteger(value.count) && value.count >= 0
    ? Math.min(value.count, 999_999_999)
    : 0;
  return { enabled: value.enabled === true, count };
}

export async function readCommunityStats(): Promise<CommunityStats> {
  try {
    const rows = await prisma.$queryRaw<Array<{ config: unknown }>>`
      SELECT config FROM bot_menu_settings WHERE id = ${COMMUNITY_STATS_SETTING_ID} LIMIT 1
    `;
    return parseCommunityStats(rows[0]?.config);
  } catch {
    return { ...DEFAULT_COMMUNITY_STATS };
  }
}

export async function readCommunityStatsRecord(): Promise<{ stats: CommunityStats; configured: boolean }> {
  try {
    const rows = await prisma.$queryRaw<Array<{ config: unknown }>>`
      SELECT config FROM bot_menu_settings WHERE id = ${COMMUNITY_STATS_SETTING_ID} LIMIT 1
    `;
    if (!rows[0]) return { stats: { ...DEFAULT_COMMUNITY_STATS }, configured: false };
    return { stats: parseCommunityStats(rows[0].config), configured: true };
  } catch {
    return { stats: { ...DEFAULT_COMMUNITY_STATS }, configured: false };
  }
}

export async function writeCommunityStats(tx: Prisma.TransactionClient, stats: CommunityStats): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO bot_menu_settings (id, config, updated_at)
    VALUES (${COMMUNITY_STATS_SETTING_ID}, ${JSON.stringify(stats)}::jsonb, NOW())
    ON CONFLICT (id) DO UPDATE
    SET config = EXCLUDED.config, updated_at = NOW()
  `;
}
