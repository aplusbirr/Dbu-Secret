import { demoComments, demoFeed, emptyReactions, type CommentItem, type Confession, type ReactionKind, type Reactions } from './data';
import { ensureAnonymousId, readHiddenConfessionIds, readOwnConfessions } from './storage';
import { webApp } from './telegram';

export interface FeedPage {
  items: Confession[];
  source: 'live' | 'demo' | 'preview';
}

const API = import.meta.env.VITE_API_URL ?? '/api/v1';

function mapReactions(raw: unknown): Reactions {
  const out = emptyReactions();
  if (raw && typeof raw === 'object') {
    for (const kind of Object.keys(out) as ReactionKind[]) {
      const value = Number((raw as Record<string, unknown>)[kind] ?? 0);
      if (Number.isFinite(value) && value > 0) out[kind] = value;
    }
  }
  return out;
}

function mapItem(raw: Record<string, any>): Confession {
  return {
    id: String(raw.id),
    number: Number(raw.confessionNumber ?? raw.confession_number ?? 0),
    content: String(raw.content ?? ''),
    category: String(raw.category?.nameEn ?? raw.category ?? 'Other'),
    categoryAm: String(raw.category?.nameAm ?? raw.categoryAm ?? 'ሌላ'),
    createdAt: relative(raw.publishedAt ?? raw.createdAt),
    reactions: mapReactions(raw.reactions),
    comments: Number(raw.comments ?? 0),
    media: raw.media && ['image', 'video'].includes(raw.media.type)
      ? { type: raw.media.type, url: `${API}/confessions/${encodeURIComponent(String(raw.id))}/media` }
      : undefined,
  };
}

function relative(iso: string | undefined): string {
  if (!iso) return 'now';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'now';
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

export function authHeaders(): HeadersInit {
  return webApp?.initData
    ? { 'X-Telegram-Init-Data': webApp.initData }
    : { 'X-Anonymous-Id': ensureAnonymousId() };
}

function localPreviewFeed(): Confession[] {
  const hidden = new Set(readHiddenConfessionIds());
  const baseNumber = Math.max(0, ...demoFeed.map((item) => item.number));
  const own = readOwnConfessions()
    .filter((item) => item.status !== 'rejected' && !hidden.has(item.id))
    .map((item, idx, list) => ({
      id: item.id,
      number: item.number > 0 ? item.number : baseNumber + (list.length - idx),
      content: item.content,
      category: item.category,
      categoryAm: item.categoryAm,
      createdAt: relative(item.createdAt),
      reactions: emptyReactions(),
      comments: 0,
      media: item.media,
    }));
  return [...own, ...demoFeed.filter((item) => !hidden.has(item.id))];
}

export async function loadFeed(category?: string): Promise<FeedPage> {
  const qs = new URLSearchParams({ status: 'published', pageSize: '30' });
  if (category) qs.set('category', category);
  try {
    const res = await fetch(`${API}/confessions?${qs}`, { headers: authHeaders() });
    if (!res.ok) throw new Error(String(res.status));
    const body = await res.json();
    const items: Confession[] = (body.items ?? []).map(mapItem).filter((c: Confession) => c.content);
    return { items, source: 'live' };
  } catch {
    return { items: localPreviewFeed(), source: webApp?.initData ? 'demo' : 'preview' };
  }
}

export interface Submission {
  content: string;
  categorySlug: string | null;
  language: 'en' | 'am';
  media?: { mime: string; data: string };
}

export interface CreatedConfession {
  id: string;
  status: 'pending' | 'published' | 'rejected';
  createdAt: string;
  localOnly?: boolean;
}

export async function submitConfession(input: Submission): Promise<CreatedConfession> {
  const res = await fetch(`${API}/confessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? `Could not send (${res.status}). Your draft is still here; please try again.`);
  }
  const body = await res.json().catch(() => null);
  return {
    id: typeof body?.id === 'string' ? body.id : `local-${Date.now()}`,
    status: body?.status === 'published' || body?.status === 'rejected' ? body.status : 'pending',
    createdAt: typeof body?.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
  };
}

export interface ReactionResult {
  active: boolean;
  reactions: Reactions;
}

/** Throws when the live API is unavailable or the viewer has no Telegram session. */
export async function reactTo(confessionId: string, kind: ReactionKind): Promise<ReactionResult> {
  const res = await fetch(`${API}/confessions/${confessionId}/reactions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ kind }),
  });
  if (!res.ok) throw new Error(`Reaction failed (${res.status})`);
  const body = await res.json();
  return { active: Boolean(body.active), reactions: mapReactions(body.reactions) };
}

export async function loadComments(confessionId: string): Promise<CommentItem[]> {
  const res = await fetch(`${API}/confessions/${confessionId}/comments`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`Comments failed (${res.status})`);
  const body = await res.json();
  return (body.items ?? []).map((raw: Record<string, unknown>) => ({
    id: String(raw.id),
    content: String(raw.content ?? ''),
    createdAt: relative(String(raw.createdAt ?? '')),
  }));
}

/** Comments seeded with the demo feed, so the thread is never blank offline. */
export function demoThread(confessionId: string): CommentItem[] {
  return demoComments[confessionId] ?? [];
}

export async function postComment(confessionId: string, content: string): Promise<CommentItem> {
  const res = await fetch(`${API}/confessions/${confessionId}/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) throw new Error(`Comment failed (${res.status})`);
  const body = await res.json();
  return { id: String(body.id), content: String(body.content ?? content), createdAt: 'now', mine: true };
}

export async function reportConfession(input: {
  confessionId: string;
  reason: string;
  note?: string;
}): Promise<void> {
  try {
    await fetch(`${API}/confessions/${encodeURIComponent(input.confessionId)}/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ reason: input.reason, note: input.note }),
    });
  } catch {
    // Saved locally in storage so the report is still preserved offline/in preview.
  }
}
