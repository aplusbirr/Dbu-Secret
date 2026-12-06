import type { OwnConfession } from './storage';

/** The server's word on one confession this account sent (GET /confessions/mine), with its visible comment count. */
export type ServerStatus = { id: string; status: string; confessionNumber: number | null; comments?: number };

/** Each confession's comment count, as the server gave it. */
export function commentCountsFrom(server: ServerStatus[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of server) if (row.comments !== undefined) counts[row.id] = row.comments;
  return counts;
}

export type OwnStatusChange = { id: string; patch: { status: OwnConfession['status']; number: number } };

/* My confessions shows three states: published, not published (rejected or removed), and waiting (everything else). */
function shownStatus(serverStatus: string): OwnConfession['status'] {
  if (serverStatus === 'published') return 'published';
  if (serverStatus === 'rejected' || serverStatus === 'removed') return 'rejected';
  return 'pending';
}

/**
 * What to update in the list this device keeps, now that the server says where each post stands: a post an admin
 * approved shows as published with its number. Only posts whose status or number changed are returned.
 */
export function mergeServerStatuses(local: OwnConfession[], server: ServerStatus[]): OwnStatusChange[] {
  const byId = new Map(server.map((row) => [row.id, row]));
  const changes: OwnStatusChange[] = [];
  for (const post of local) {
    const row = byId.get(post.id);
    if (!row) continue;
    const status = shownStatus(row.status);
    const number = row.confessionNumber ?? post.number;
    if (status !== post.status || number !== post.number) changes.push({ id: post.id, patch: { status, number } });
  }
  return changes;
}
