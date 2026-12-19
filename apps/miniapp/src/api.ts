import { demoComments, demoFeed, emptyReactions, type CommentItem, type Confession, type ReactionKind, type Reactions } from './data';
import { ensureAnonymousId, readHiddenConfessionIds, readOwnConfessions, type UserGender } from './storage';
import { webApp } from './telegram';
import type { ServerStatus } from './ownStatus';
import { readAttachment } from './media';
import { announceSessionExpired } from './sessionExpiry';

export interface FeedPage {
  items: Confession[];
  source: 'live' | 'demo' | 'preview' | 'error';
  total: number;
  page: number;
  pageSize: number;
}

const API = import.meta.env.VITE_API_URL ?? '/api/v1';
let cachedUsername: string | null = null;
let usernameRequest: Promise<string> | null = null;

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
    authorAlias: typeof raw.authorAlias === 'string' ? raw.authorAlias : undefined,
    authorGender: raw.authorGender === 'male' || raw.authorGender === 'female' ? raw.authorGender : null,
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

export async function loadMyUsername(): Promise<string> {
  if (cachedUsername !== null) return cachedUsername;
  if (!usernameRequest) {
    usernameRequest = fetch(`${API}/profile/alias`, { headers: authHeaders() })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Could not load username (${res.status})`);
        const body = await res.json();
        if (typeof body?.alias !== 'string') throw new Error('The server returned an invalid username.');
        cachedUsername = body.alias;
        return body.alias;
      })
      .finally(() => {
        usernameRequest = null;
      });
  }
  return usernameRequest;
}

export async function loadMyUsernameStatus(): Promise<{ alias: string; nextChangeAt: string | null }> {
  const res = await fetch(`${API}/profile/alias`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`Could not load username (${res.status})`);
  const body = await res.json();
  if (typeof body?.alias !== 'string') throw new Error('The server returned an invalid username.');
  cachedUsername = body.alias;
  return { alias: body.alias, nextChangeAt: typeof body.nextChangeAt === 'string' ? body.nextChangeAt : null };
}

export async function saveMyUsername(alias: string): Promise<string> {
  const res = await fetch(`${API}/profile/alias`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ alias }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const error = new Error(body?.error?.message ?? `Could not save username (${res.status})`);
    Object.assign(error, { status: res.status, code: body?.error?.code });
    throw error;
  }
  const body = await res.json();
  if (typeof body?.alias !== 'string') throw new Error('The server returned an invalid username.');
  cachedUsername = body.alias;
  return body.alias;
}

export interface GenderState {
  gender: UserGender | null;
  /** When it may change again, or null when it may change now. */
  nextChangeAt: string | null;
}

function genderState(body: { gender?: unknown; nextChangeAt?: unknown } | null): GenderState {
  return {
    gender: body?.gender === 'male' || body?.gender === 'female' ? body.gender : null,
    nextChangeAt: typeof body?.nextChangeAt === 'string' ? body.nextChangeAt : null,
  };
}

export async function loadMyGender(): Promise<GenderState> {
  const res = await fetch(`${API}/profile/gender`, { headers: authHeaders(), cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not load gender (${res.status})`);
  return genderState(await res.json());
}

export async function saveMyGender(gender: UserGender | null): Promise<GenderState> {
  const res = await fetch(`${API}/profile/gender`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ gender }),
  });
  if (!res.ok) throw await problem(res, `Could not save gender (${res.status}).`);
  return genderState(await res.json());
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

const FEED_CACHE_PREFIX = 'dbu-feed-cache-v1:';
const FEED_MEMORY_TTL_MS = 8_000;
const feedMemory = new Map<string, { page: FeedPage; expires: number }>();
const feedRequests = new Map<string, Promise<FeedPage>>();

/** The last feed this device loaded, so the next open can show it before the network answers. */
export function readCachedFeed(category?: string): Confession[] | null {
  try {
    const raw = localStorage.getItem(FEED_CACHE_PREFIX + (category ?? 'all'));
    const items = raw ? (JSON.parse(raw) as Confession[]) : null;
    return Array.isArray(items) && items.length > 0 ? items : null;
  } catch {
    return null;
  }
}

function writeCachedFeed(category: string | undefined, items: Confession[]) {
  try {
    localStorage.setItem(FEED_CACHE_PREFIX + (category ?? 'all'), JSON.stringify(items.slice(0, 30)));
  } catch {
    /* storage full or blocked: the feed just loads normally next time */
  }
}

/** One published confession by its number, for a link to a post the feed hasn't loaded; null when it is gone. */
export async function loadPostByNumber(number: number): Promise<Confession | null> {
  if (!Number.isSafeInteger(number) || number <= 0) return null;
  try {
    // The feed's search answers "#<number>" with exactly that confession.
    const page = await loadFeed(undefined, { search: `#${number}` });
    if (page.source !== 'live') return null;
    return page.items.find((item) => item.number === number) ?? null;
  } catch {
    return null;
  }
}

export async function loadFeed(
  category?: string,
  /** sort 'top' lists the confessions with the most reactions first; the default is newest first. */
  options: { page?: number; force?: boolean; search?: string; sort?: 'latest' | 'top' } = {},
): Promise<FeedPage> {
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = 30;
  const search = options.search?.trim() ?? '';
  const sort = options.sort === 'top' ? 'top' : 'latest';
  const key = `${category ?? 'all'}:${search.toLowerCase()}:${page}:${sort}`;
  const cachedMemory = feedMemory.get(key);
  if (!options.force && cachedMemory && cachedMemory.expires > Date.now()) return cachedMemory.page;
  const pending = feedRequests.get(key);
  if (pending) return pending;

  const qs = new URLSearchParams({ status: 'published', page: String(page), pageSize: String(pageSize) });
  if (category) qs.set('category', category);
  if (search) qs.set('search', search);
  if (sort === 'top') qs.set('sort', 'top');
  const request = (async () => {
    try {
      const res = await fetch(`${API}/confessions?${qs}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      const items: Confession[] = (body.items ?? []).map(mapItem).filter((c: Confession) => c.content || c.media);
      const result = {
        items,
        source: 'live' as const,
        total: Number.isSafeInteger(body.total) && body.total >= 0 ? body.total : items.length,
        page,
        pageSize: Number.isSafeInteger(body.pageSize) && body.pageSize > 0 ? body.pageSize : pageSize,
      };
      if (page === 1 && !search && sort === 'latest' && items.length > 0) writeCachedFeed(category, items);
      feedMemory.set(key, { page: result, expires: Date.now() + FEED_MEMORY_TTL_MS });
      return result;
    } catch {
      const telegramClient = Boolean(webApp?.initData);
      const preview = telegramClient
        ? (page === 1 && !search && sort === 'latest' ? readCachedFeed(category) ?? [] : [])
        : (page === 1 ? localPreviewFeed().slice(0, pageSize) : []);
      const result = {
        items: preview,
        source: telegramClient ? 'error' as const : 'preview' as const,
        total: page === 1 ? preview.length : 0,
        page,
        pageSize,
      };
      feedMemory.set(key, { page: result, expires: Date.now() + 2_000 });
      return result;
    }
  })();
  feedRequests.set(key, request);
  try {
    return await request;
  } finally {
    feedRequests.delete(key);
  }
}

export interface TopicCounts {
  /** Every published confession. */
  total: number;
  /** Published confessions per topic slug. */
  counts: Record<string, number>;
}

const TOPICS_MEMORY_TTL_MS = 30_000;
let topicsMemory: { value: TopicCounts; expires: number } | null = null;

/** How many confessions each topic holds, for Browse. Null when the counts can't be loaded. */
export async function loadTopics(options: { force?: boolean } = {}): Promise<TopicCounts | null> {
  if (!options.force && topicsMemory && topicsMemory.expires > Date.now()) return topicsMemory.value;
  try {
    const res = await fetch(`${API}/confessions/topics`, { headers: authHeaders() });
    if (!res.ok) throw new Error(String(res.status));
    const body = await res.json();
    if (!Number.isSafeInteger(body?.total) || body.total < 0 || !Array.isArray(body.topics)) {
      throw new Error('The server returned invalid topic counts.');
    }
    const counts: Record<string, number> = {};
    for (const topic of body.topics) {
      if (typeof topic?.slug === 'string' && Number.isSafeInteger(topic.count) && topic.count >= 0) {
        counts[topic.slug] = topic.count;
      }
    }
    const value = { total: body.total as number, counts };
    topicsMemory = { value, expires: Date.now() + TOPICS_MEMORY_TTL_MS };
    return value;
  } catch {
    return null;
  }
}

export interface Submission {
  content: string;
  categorySlug: string | null;
  language: 'en' | 'am';
  media?: { mime: string; data: string };
  upload?: { id: string; token: string };
}

/** An attachment ready to go with a confession: sent ahead to storage, or inline. */
export type PreparedAttachment =
  | { upload: { id: string; token: string } }
  | { media: { mime: string; data: string } };

interface UploadSlot {
  mode: 'direct';
  id: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  token: string;
}

function putFile(slot: UploadSlot, file: File, onProgress?: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(slot.method ?? 'PUT', slot.url);
    for (const [name, value] of Object.entries(slot.headers ?? { 'Content-Type': file.type })) {
      xhr.setRequestHeader(name, value);
    }
    xhr.timeout = 10 * 60 * 1000;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`The attachment could not be uploaded (${xhr.status}). Please try again.`));
    xhr.onerror = () => reject(new Error('The attachment could not be uploaded. Check your connection and try again.'));
    xhr.ontimeout = () => reject(new Error('The upload took too long. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('The upload was interrupted. Please try again.'));
    xhr.send(file);
  });
}

/**
 * Sends an attachment ahead of its confession. When the API offers a direct
 * upload, the file goes straight to storage, since Vercel caps API request
 * bodies at 4.5 MB. Otherwise it is read into the confession request as before.
 */
export async function prepareAttachment(file: File, onProgress?: (fraction: number) => void): Promise<PreparedAttachment> {
  let res: Response;
  try {
    res = await fetch(`${API}/confessions/uploads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ mime: file.type, size: file.size }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error('Could not reach the server to send the attachment. Check your connection and try again.');
  }
  // 404: an older API without direct uploads.
  const slot = res.status === 404 ? null : ((await res.json().catch(() => null)) as UploadSlot | { mode: 'inline'; error?: { message?: string } } | null);
  if (res.status !== 404 && !res.ok) {
    throw new Error((slot as { error?: { message?: string } } | null)?.error?.message ?? `Could not send the attachment (${res.status}). Please try again.`);
  }
  if (!slot || slot.mode !== 'direct') return { media: await readAttachment(file) };
  await putFile(slot, file, onProgress);
  return { upload: { id: slot.id, token: slot.token } };
}

/**
 * Whether confessions sent in Telegram go live at once. Anything but a clear "on" reads as off, so the app
 * never promises instant publishing that the server has not confirmed.
 */
export async function fetchPublishingSettings(): Promise<{ autoPublish: boolean; communityStats: { enabled: boolean; count: number }; publicStats: { confessions: number; replies: number; boards: number } | null; homeHero: unknown }> {
  try {
    const res = await fetch(`${API}/confessions/settings`, { cache: 'no-store' });
    if (!res.ok) return { autoPublish: false, communityStats: { enabled: false, count: 0 }, publicStats: null, homeHero: null };
    const body = await res.json().catch(() => null);
    return {
      autoPublish: body?.autoPublish === true,
      communityStats: {
        enabled: body?.communityStats?.enabled === true,
        count: typeof body?.communityStats?.count === 'number' && Number.isFinite(body.communityStats.count)
          ? Math.max(0, Math.min(999_999_999, Math.floor(body.communityStats.count)))
          : 0,
      },
      publicStats: body?.publicStats && ['confessions', 'replies', 'boards'].every((key) => typeof body.publicStats[key] === 'number')
      ? body.publicStats as { confessions: number; replies: number; boards: number }
      : null,
      homeHero: body?.homeHero ?? null,
    };
  } catch {
    return { autoPublish: false, communityStats: { enabled: false, count: 0 }, publicStats: null, homeHero: null };
  }
}

function isServerStatus(row: unknown): row is ServerStatus {
  const item = row as Partial<ServerStatus> | null;
  return (
    typeof item?.id === 'string' &&
    typeof item.status === 'string' &&
    (item.confessionNumber === null || Number.isSafeInteger(item.confessionNumber))
  );
}

/** Where each confession this account sent stands on the server, so My confessions can show approvals. Empty when it can't tell. */
export async function fetchMyConfessionStatuses(): Promise<ServerStatus[]> {
  try {
    const res = await fetch(`${API}/confessions/mine`, { headers: authHeaders(), cache: 'no-store' });
    if (!res.ok) return [];
    const body = await res.json().catch(() => null);
    if (!Array.isArray(body?.items)) return [];
    return (body.items as unknown[])
      .filter(isServerStatus)
      .map(({ id, status, confessionNumber, comments }) => ({
        id,
        status,
        confessionNumber,
        ...(Number.isSafeInteger(comments) && Number(comments) >= 0 ? { comments } : {}),
      }));
  } catch {
    return [];
  }
}

export interface CreatedConfession {
  id: string;
  number: number;
  status: 'pending' | 'published' | 'rejected';
  createdAt: string;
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
    const error = new Error(body?.error?.message ?? `Could not send (${res.status}). Your draft is still here; please try again.`);
    // A posting limit also says which limit and its numbers, so the composer can explain it in Amharic.
    Object.assign(error, {
      status: res.status,
      code: typeof body?.error?.code === 'string' ? body.error.code : null,
      max: Number.isSafeInteger(body?.error?.max) ? body.error.max : null,
      minutes: Number.isSafeInteger(body?.error?.minutes) ? body.error.minutes : null,
    });
    throw error;
  }
  const body = await res.json().catch(() => null);
  return {
    id: typeof body?.id === 'string' ? body.id : `local-${Date.now()}`,
    number: Number.isSafeInteger(body?.confessionNumber) ? body.confessionNumber : 0,
    status: body?.status === 'published' || body?.status === 'rejected' ? body.status : 'pending',
    createdAt: typeof body?.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
  };
}

export async function editConfession(
  confessionId: string,
  input: { content: string; categorySlug: string | null },
): Promise<void> {
  const res = await fetch(`${API}/confessions/${encodeURIComponent(confessionId)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await problem(res, `Could not update confession (${res.status}).`);
}

export async function deleteConfession(confessionId: string): Promise<void> {
  const res = await fetch(`${API}/confessions/${encodeURIComponent(confessionId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) throw await problem(res, `Could not delete confession (${res.status}).`);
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

/** One comment as the server sends it, for the list and for a comment just posted. */
function mapComment(raw: Record<string, unknown>, createdAt: string, confessionId?: string): CommentItem {
  const rawMedia = raw.media as { kind?: unknown; seconds?: unknown } | null | undefined;
  const kind: 'photo' | 'voice' | null =
    rawMedia?.kind === 'photo' ? 'photo' : rawMedia?.kind === 'voice' ? 'voice' : null;
  const id = String(raw.id);
  const media = kind && confessionId
    ? {
        kind,
        url: `${API}/confessions/${encodeURIComponent(confessionId)}/comments/${encodeURIComponent(id)}/media`,
        duration: typeof rawMedia?.seconds === 'number' ? rawMedia.seconds : undefined,
      }
    : undefined;
  return {
    id,
    content: String(raw.content ?? ''),
    // An Author comment comes without a username; the sheet shows the Author name instead.
    authorAlias: typeof raw.authorAlias === 'string' ? raw.authorAlias : undefined,
    createdAt,
    mine: raw.mine === true,
    asConfessor: raw.asConfessor === true,
    parentId: typeof raw.parentId === 'string' ? raw.parentId : undefined,
    replyToId: typeof raw.replyToId === 'string' ? raw.replyToId : undefined,
    media,
    likes: typeof raw.likes === 'number' ? raw.likes : 0,
    dislikes: typeof raw.dislikes === 'number' ? raw.dislikes : 0,
    liked: raw.liked === true,
    disliked: raw.disliked === true,
  };
}

/** A failure the server explained in words meant for the person using the app. */
/** A refusal the server explained: its error code ("comment_rate_limited") and its (English) message. */
class ServerReason extends Error {
  readonly code: string | null;

  constructor(message: string, code: string | null) {
    super(message);
    this.code = code;
  }
}

async function problem(res: Response, fallback: string): Promise<Error> {
  const body = await res.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
  const message = body?.error?.message;
  const code = body?.error?.code ?? null;
  // A refused login while the app holds Telegram launch data means that data has expired: ask for a reopen.
  if (res.status === 401 && code === 'unauthorized' && webApp?.initData) announceSessionExpired();
  return message ? new ServerReason(message, code) : new Error(fallback);
}

/** The server's refusal code carried by a failed call, or null (no connection, crash). */
export function refusalCode(cause: unknown): string | null {
  return cause instanceof ServerReason ? cause.code : null;
}

/**
 * What to tell the person when a comment or like fails: the app's own words for a refusal it knows by its code
 * (`byCode`, in the reader's language), else the server's reason ("That comment is not available any more."),
 * else `fallback` (no connection, a crash).
 */
export function failureNote(cause: unknown, fallback: string, byCode: Record<string, string> = {}): string {
  if (!(cause instanceof ServerReason)) return fallback;
  return (cause.code ? byCode[cause.code] : undefined) ?? cause.message;
}

/** The longest comment. The server's limit is `COMMENT_MAX_LENGTH` in @dbu/types, and a test keeps the two equal. */
export const COMMENT_MAX = 2000;

/** One page of a confession's comments, as the server sends it. */
interface CommentPage {
  items?: Array<Record<string, unknown>>;
  viewerIsAuthor?: boolean;
  nextCursor?: string | null;
  pollFrom?: string;
}

/**
 * Loads a confession's comments, every page of them, oldest first. With `since`, only those written at or after
 * that time (a live check). `pollFrom` is where the next live check starts, by the server's clock; it is null when
 * the server is too old to say, and then nothing polls.
 */
export async function loadComments(
  confessionId: string,
  since?: string,
): Promise<{ items: CommentItem[]; viewerIsAuthor: boolean; pollFrom: string | null }> {
  const fetchPage = async (query: string): Promise<CommentPage> => {
    const res = await fetch(`${API}/confessions/${confessionId}/comments${query}`, { headers: authHeaders() });
    if (!res.ok) throw new Error(`Comments failed (${res.status})`);
    return res.json();
  };
  const first = await fetchPage(since ? `?since=${encodeURIComponent(since)}` : '');
  const raws = [...(first.items ?? [])];
  // Follow the pages to the end; a cursor seen before means a confused server, so stop there.
  const followed = new Set<string>();
  let cursor = first.nextCursor;
  while (cursor && !followed.has(cursor)) {
    followed.add(cursor);
    const page = await fetchPage(`?cursor=${encodeURIComponent(cursor)}`);
    raws.push(...(page.items ?? []));
    cursor = page.nextCursor;
  }
  return {
    items: raws.map((raw) => mapComment(raw, relative(String(raw.createdAt ?? '')), confessionId)),
    // Whether the viewer wrote the confession, so they can answer as "Author".
    viewerIsAuthor: first.viewerIsAuthor === true,
    pollFrom: typeof first.pollFrom === 'string' ? first.pollFrom : null,
  };
}

export interface CommentVoteResult {
  likes: number;
  dislikes: number;
  liked: boolean;
  disliked: boolean;
}

async function sendCommentVote(
  confessionId: string,
  commentId: string,
  action: 'like' | 'dislike',
  active: boolean,
): Promise<CommentVoteResult> {
  const res = await fetch(
    `${API}/confessions/${encodeURIComponent(confessionId)}/comments/${encodeURIComponent(commentId)}/${action}`,
    { method: active ? 'PUT' : 'DELETE', headers: authHeaders() },
  );
  if (!res.ok) throw await problem(res, `Could not update the ${action} (${res.status}).`);
  const body = await res.json();
  return {
    likes: Number(body.likes ?? 0),
    dislikes: Number(body.dislikes ?? 0),
    liked: body.liked === true,
    disliked: body.disliked === true,
  };
}

/** Likes or unlikes a comment for everyone. Returns the counts and states the server now holds. */
export async function setCommentLike(
  confessionId: string,
  commentId: string,
  liked: boolean,
): Promise<CommentVoteResult> {
  return sendCommentVote(confessionId, commentId, 'like', liked);
}

/** Dislikes or undislikes a comment for everyone. Returns the counts and states the server now holds. */
export async function setCommentDislike(
  confessionId: string,
  commentId: string,
  disliked: boolean,
): Promise<CommentVoteResult> {
  return sendCommentVote(confessionId, commentId, 'dislike', disliked);
}

/** Comments seeded with the demo feed, so the thread is never blank offline. */
export function demoThread(confessionId: string): CommentItem[] {
  return demoComments[confessionId] ?? [];
}

export interface CommentMediaUpload {
  mime: string;
  data: string;
  seconds?: number;
}

/** Posts a comment, or a reply to `replyToId` (which joins that comment's thread). */
export async function postComment(
  confessionId: string,
  input: { content: string; replyToId?: string; asConfessor?: boolean; media?: CommentMediaUpload },
): Promise<CommentItem> {
  const res = await fetch(`${API}/confessions/${confessionId}/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify({
      content: input.content,
      replyToId: input.replyToId,
      asConfessor: input.asConfessor,
      ...(input.media ? { media: input.media } : {}),
    }),
  });
  if (!res.ok) throw await problem(res, `Comment failed (${res.status})`);
  const body = await res.json();
  return { ...mapComment({ content: input.content, ...body }, 'now', confessionId), mine: true };
}

export async function editComment(confessionId: string, commentId: string, content: string): Promise<void> {
  const res = await fetch(
    `${API}/confessions/${encodeURIComponent(confessionId)}/comments/${encodeURIComponent(commentId)}`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ content }),
    },
  );
  if (!res.ok) throw await problem(res, `Could not update comment (${res.status}).`);
}

export async function deleteRemoteComment(confessionId: string, commentId: string): Promise<void> {
  const res = await fetch(
    `${API}/confessions/${encodeURIComponent(confessionId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE', headers: authHeaders() },
  );
  if (!res.ok) throw await problem(res, `Could not delete comment (${res.status}).`);
}

export async function reportComment(input: {
  confessionId: string;
  commentId: string;
  reason: string;
  note?: string;
}): Promise<void> {
  const res = await fetch(
    `${API}/confessions/${encodeURIComponent(input.confessionId)}/comments/${encodeURIComponent(input.commentId)}/report`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ reason: input.reason, note: input.note }),
    },
  );
  if (!res.ok) throw await problem(res, `Could not report comment (${res.status}).`);
}

export async function reportConfession(input: {
  confessionId: string;
  reason: string;
  note?: string;
}): Promise<void> {
  const res = await fetch(`${API}/confessions/${encodeURIComponent(input.confessionId)}/report`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ reason: input.reason, note: input.note }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? `Report failed (${res.status})`);
  }
}

export async function loadBotStaffAccess(): Promise<boolean> {
  if (!webApp?.initData) return false;
  try {
    const res = await fetch(`${API}/profile/staff-access`, { headers: authHeaders() });
    if (!res.ok) return false;
    const body = await res.json().catch(() => null);
    return body?.isBotAdmin === true;
  } catch {
    return false;
  }
}
