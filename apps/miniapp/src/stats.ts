import { authHeaders } from './api';
import { emptyReactions, type Reactions } from './data';

const API = import.meta.env.VITE_API_URL ?? '/api/v1';

export interface ReactionsReceived {
  total: number;
  byKind: Reactions;
}

/** How many reactions this student's own published confessions have received. */
export async function loadReactionsReceived(): Promise<ReactionsReceived> {
  const res = await fetch(`${API}/profile/reactions`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`Could not load reactions (${res.status})`);
  const body = await res.json();
  const byKind = emptyReactions();
  for (const kind of Object.keys(byKind) as Array<keyof Reactions>) {
    const value = Number(body?.byKind?.[kind]);
    byKind[kind] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }
  return { total: Object.values(byKind).reduce((sum, n) => sum + n, 0), byKind };
}
