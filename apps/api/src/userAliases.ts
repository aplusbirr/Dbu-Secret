import { randomInt } from 'node:crypto';
import { prisma } from '@dbu/database';

const adjectives = ['Quiet', 'Amber', 'Gentle', 'Brave', 'Golden', 'Curious', 'Kind', 'Bright', 'Calm', 'Lucky'];
const nouns = ['Cedar', 'River', 'Falcon', 'Willow', 'Comet', 'Maple', 'Lantern', 'Wren', 'Acacia', 'Sparrow'];

export function usernameKey(alias: string): string {
  return alias.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function randomUsername(): string {
  const adjective = adjectives[randomInt(adjectives.length)] ?? 'Quiet';
  const noun = nouns[randomInt(nouns.length)] ?? 'Cedar';
  return `${adjective} ${noun} ${randomInt(100000, 1_000_000)}`;
}

function isUniqueConflict(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'P2002');
}

export async function ensureUsername(userId: string): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { alias: true },
    });
    if (user?.alias) return user.alias;

    const alias = randomUsername();
    const key = usernameKey(alias);
    try {
      const owner = await prisma.$queryRaw<Array<{ userId: string }>>`
        SELECT user_id AS "userId" FROM username_claims WHERE alias_key = ${key}
      `;
      if (owner[0] && owner[0].userId !== userId) continue;
      if (!owner[0]) {
        await prisma.$executeRaw`
          INSERT INTO username_claims (alias_key, alias, user_id) VALUES (${key}, ${alias}, ${userId})
        `;
      }
      const updated = await prisma.user.updateMany({
        where: { id: userId, alias: null },
        data: { alias, aliasKey: key },
      });
      if (updated.count === 1) return alias;
      const current = await prisma.user.findUnique({
        where: { id: userId },
        select: { alias: true },
      });
      if (current?.alias) return current.alias;
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
    }
  }
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { alias: true },
  });
  if (existing?.alias) return existing.alias;
  throw new Error('Could not allocate a unique username after multiple attempts.');
}

export class UsernameTakenError extends Error {}

export async function updateUsername(userId: string, alias: string): Promise<void> {
  const key = usernameKey(alias);
  await prisma.$transaction(async (tx) => {
    const claims = await tx.$queryRaw<Array<{ userId: string }>>`
      SELECT user_id AS "userId" FROM username_claims WHERE alias_key = ${key}
    `;
    const claim = claims[0];
    if (claim && claim.userId !== userId) throw new UsernameTakenError();
    if (!claim) {
      await tx.$executeRaw`
        INSERT INTO username_claims (alias_key, alias, user_id) VALUES (${key}, ${alias}, ${userId})
      `;
    }
    await tx.user.update({
      where: { id: userId },
      data: { alias, aliasKey: key },
    });
  });
}
