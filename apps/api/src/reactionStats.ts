import { prisma, Prisma } from '@dbu/database';

export const REACTION_KINDS = ['like', 'love', 'dislike', 'haha', 'sad', 'cry', 'vomit', 'middle', 'angry', 'wow', 'clap', 'fire'] as const;
export type ReactionKindName = (typeof REACTION_KINDS)[number];

/** Reactions people left on one account's published confessions. */
export interface ReactionsReceived {
  total: number;
  byKind: Record<ReactionKindName, number>;
}

export function noReactions(): ReactionsReceived {
  return { total: 0, byKind: { like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0, middle: 0, angry: 0, wow: 0, clap: 0, fire: 0 } };
}

/**
 * Reactions each of the given accounts has received, in one grouped query.
 * Only published confessions count, since nobody can react to the others.
 */
export async function reactionsReceived(authorIds: string[]): Promise<Map<string, ReactionsReceived>> {
  const totals = new Map<string, ReactionsReceived>();
  if (authorIds.length === 0) return totals;
  const rows = await prisma.$queryRaw<Array<{ authorId: string; kind: string; count: number }>>`
    SELECT c.author_id AS "authorId", r.kind AS kind, COUNT(*)::int AS count
    FROM reactions r
    JOIN confessions c ON c.id = r.confession_id
    WHERE c.author_id IN (${Prisma.join(authorIds)})
      AND c.status::text IN ('published', 'approved')
    GROUP BY c.author_id, r.kind
  `;
  for (const row of rows) {
    const entry = totals.get(row.authorId) ?? noReactions();
    totals.set(row.authorId, entry);
    if ((REACTION_KINDS as readonly string[]).includes(row.kind)) {
      entry.byKind[row.kind as ReactionKindName] += row.count;
      entry.total += row.count;
    }
  }
  return totals;
}
