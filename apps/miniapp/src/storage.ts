import type { CommentItem, CommentMedia, Reactions } from './data';

const PREFIX = 'dbu-mini:';

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Private mode or storage full — preferences simply don't persist.
  }
}

export function ensureAnonymousId(): string {
  const saved = readJson<string | null>('anonymous-id', null);
  if (saved) return saved;
  const id = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  writeJson('anonymous-id', id);
  return id;
}

/** Reactions the live API could not record (no Telegram session / offline). */
export type LocalReaction = 'like' | 'love' | 'dislike' | 'haha' | 'sad' | 'cry' | 'vomit' | 'middle' | 'angry' | 'wow' | 'clap' | 'fire';

export function readReaction(confessionId: string): LocalReaction | null {
  const map = readJson<Record<string, LocalReaction>>('reactions', {});
  return map[confessionId] ?? null;
}

export function writeReaction(confessionId: string, kind: LocalReaction | null): void {
  const map = readJson<Record<string, LocalReaction>>('reactions', {});
  if (kind) map[confessionId] = kind;
  else delete map[confessionId];
  writeJson('reactions', map);
}

/*
 * Sample confessions keep their tally on this device only, so a reaction
 * restored from storage has to be added back to the seeded count. Live
 * confessions get their tally (reaction included) from the API.
 */
export function localReactionCounts(confessionId: string, base: Reactions): Reactions {
  const saved = readReaction(confessionId);
  if (!saved || !confessionId.startsWith('demo-')) return base;
  return { ...base, [saved]: base[saved] + 1 };
}

export interface LocalComment {
  id: string;
  content: string;
  createdAt: string;
  replyTo?: string;
  parentId?: string;
  replyToId?: string;
  asConfessor?: boolean;
  media?: CommentMedia;
}

export function readComments(confessionId: string): CommentItem[] {
  const map = readJson<Record<string, LocalComment[]>>('comments', {});
  /* Everything in the local store was written on this device, so it is the reader's own. */
  return (map[confessionId] ?? []).map((comment) => ({
    ...comment,
    mine: !comment.asConfessor,
    isLocal: true,
  }));
}

export function appendComment(confessionId: string, comment: LocalComment): void {
  const map = readJson<Record<string, LocalComment[]>>('comments', {});
  map[confessionId] = [...(map[confessionId] ?? []), comment];
  writeJson('comments', map);
}

export function updateComment(confessionId: string, commentId: string, content: string): void {
  const map = readJson<Record<string, LocalComment[]>>('comments', {});
  const list = map[confessionId];
  if (!list) return;
  map[confessionId] = list.map((item) => (item.id === commentId ? { ...item, content } : item));
  writeJson('comments', map);
}

export function deleteComment(confessionId: string, commentId: string): void {
  const map = readJson<Record<string, LocalComment[]>>('comments', {});
  const list = map[confessionId];
  if (!list) return;
  map[confessionId] = list.filter((item) => item.id !== commentId && item.parentId !== commentId);
  writeJson('comments', map);
}

const COMMENT_LIKES_KEY = 'comment-likes';
const COMMENT_DISLIKES_KEY = 'comment-dislikes';

export function readCommentLikes(): Record<string, boolean> {
  const raw = readJson<unknown>(COMMENT_LIKES_KEY, {});
  if (!raw || typeof raw !== 'object') return {};
  return raw as Record<string, boolean>;
}

export function readCommentDislikes(): Record<string, boolean> {
  const raw = readJson<unknown>(COMMENT_DISLIKES_KEY, {});
  if (!raw || typeof raw !== 'object') return {};
  return raw as Record<string, boolean>;
}

export function isCommentLiked(commentId: string): boolean {
  return Boolean(readCommentLikes()[commentId]);
}

export function isCommentDisliked(commentId: string): boolean {
  return Boolean(readCommentDislikes()[commentId]);
}

export function toggleCommentLike(commentId: string): boolean {
  const map = { ...readCommentLikes() };
  const next = !map[commentId];
  if (next) {
    map[commentId] = true;
    const dislikes = { ...readCommentDislikes() };
    if (dislikes[commentId]) {
      delete dislikes[commentId];
      writeJson(COMMENT_DISLIKES_KEY, dislikes);
    }
  } else {
    delete map[commentId];
  }
  writeJson(COMMENT_LIKES_KEY, map);
  return next;
}

export function toggleCommentDislike(commentId: string): boolean {
  const map = { ...readCommentDislikes() };
  const next = !map[commentId];
  if (next) {
    map[commentId] = true;
    const likes = { ...readCommentLikes() };
    if (likes[commentId]) {
      delete likes[commentId];
      writeJson(COMMENT_LIKES_KEY, likes);
    }
  } else {
    delete map[commentId];
  }
  writeJson(COMMENT_DISLIKES_KEY, map);
  return next;
}

/** Anonymous display name the reader picks for themselves. */
export type UserGender = 'male' | 'female';

const GENDER_KEY = 'gender';

export function readGender(): UserGender | null {
  const value = readJson<unknown>(GENDER_KEY, null);
  return value === 'male' || value === 'female' ? value : null;
}

export function writeGender(gender: UserGender | null): void {
  if (gender === null) {
    try {
      localStorage.removeItem(PREFIX + GENDER_KEY);
    } catch {
      // ignore
    }
    return;
  }
  writeJson(GENDER_KEY, gender);
}

export function readAlias(): string | null {
  const value = readJson<string | null>('alias', null);
  return typeof value === 'string' && value.trim() ? value : null;
}

/* One name belongs to one person: every name handed out is reserved. */
const CLAIMED_KEY = 'claimed-aliases';

function readClaimed(): string[] {
  const list = readJson<unknown>(CLAIMED_KEY, []);
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

/** Same normal form `validateAlias` produces, so spacing cannot dodge a reserved name. */
function aliasKey(alias: string): string {
  return alias.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function claimAlias(alias: string): void {
  const key = aliasKey(alias);
  const list = readClaimed();
  if (list.includes(key)) return;
  list.push(key);
  writeJson(CLAIMED_KEY, list.slice(-500));
}

export function aliasTaken(alias: string): boolean {
  return readClaimed().includes(aliasKey(alias));
}

/* Names this device has already used: its owner may take them back. */
const OWN_KEY = 'own-aliases';

function readOwn(): string[] {
  const list = readJson<unknown>(OWN_KEY, []);
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

function rememberOwn(alias: string): void {
  const key = aliasKey(alias);
  const list = readOwn();
  if (list.includes(key)) return;
  list.push(key);
  writeJson(OWN_KEY, list.slice(-50));
}

/** True when this name was picked on this device before. */
export function aliasOwned(alias: string): boolean {
  return readOwn().includes(aliasKey(alias));
}

export function writeAlias(alias: string | null): void {
  writeJson('alias', alias);
  if (alias) {
    claimAlias(alias);
    rememberOwn(alias);
  }
}

const ANON_ADJECTIVES = [
  'Quiet', 'Amber', 'Gentle', 'Brave', 'Silent', 'Golden', 'Curious', 'Restless',
  'Kind', 'Steady', 'Hidden', 'Honest', 'Patient', 'Bright', 'Mellow', 'Wandering',
  'Thoughtful', 'Cheerful', 'Serene', 'Bold', 'Warm', 'Distant', 'Dusty', 'Lucky',
  'Clever', 'Shy', 'Calm', 'Northern', 'Sunny', 'Humble',
];

const ANON_NOUNS = [
  'Cedar', 'Lark', 'River', 'Wolf', 'Falcon', 'Pine', 'Owl', 'Hill',
  'Comet', 'Dove', 'Maple', 'Fox', 'Rain', 'Star', 'Breeze', 'Stone',
  'Willow', 'Sparrow', 'Dawn', 'Cloud', 'Tiger', 'Meadow', 'Harbor', 'Lantern',
  'Moss', 'Raven', 'Ocean', 'Ember', 'Wren', 'Acacia',
];

export function generateAnonName(): string {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const adjective = ANON_ADJECTIVES[Math.floor(Math.random() * ANON_ADJECTIVES.length)] ?? 'Quiet';
    const noun = ANON_NOUNS[Math.floor(Math.random() * ANON_NOUNS.length)] ?? 'Cedar';
    const digits = String(100 + Math.floor(Math.random() * 900));
    const candidate = `${adjective} ${noun} ${digits}`;
    if (!aliasTaken(candidate)) return candidate;
  }
  return `Quiet Cedar ${String(Date.now()).slice(-4)}`;
}

/** First open gets a unique anonymous name; afterwards the saved one is reused. */
export function ensureAlias(): string {
  const existing = readAlias();
  if (existing) return existing;
  const fresh = generateAnonName();
  writeAlias(fresh);
  return fresh;
}

export const ALIAS_MAX = 24;

export function validateAlias(raw: string): { value: string | null; error: 'empty' | 'long' | null } {
  const value = raw.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!value) return { value: null, error: 'empty' };
  if (value.length > ALIAS_MAX) return { value: null, error: 'long' };
  return { value, error: null };
}

/** A confession this device sent, kept so its author can follow it. */
export interface OwnConfession {
  id: string;
  number: number;
  content: string;
  category: string;
  categoryAm: string;
  categorySlug: string | null;
  createdAt: string;
  status: 'pending' | 'published' | 'rejected';
  hasMedia?: boolean;
  media?: { type: 'image' | 'video'; url: string };
}

const OWN_CONFESSIONS_KEY = 'my-confessions';

export function readOwnConfessions(): OwnConfession[] {
  const list = readJson<unknown>(OWN_CONFESSIONS_KEY, []);
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is OwnConfession => {
    if (!item || typeof item !== 'object') return false;
    const entry = item as Partial<OwnConfession>;
    return typeof entry.id === 'string' && typeof entry.content === 'string';
  });
}

export function addOwnConfession(entry: OwnConfession): void {
  const list = readOwnConfessions().filter((item) => item.id !== entry.id);
  writeJson(OWN_CONFESSIONS_KEY, [entry, ...list].slice(0, 50));
}

export function updateOwnConfession(
  id: string,
  patch: Partial<Pick<OwnConfession, 'content' | 'status' | 'number' | 'category' | 'categoryAm' | 'categorySlug'>>,
): void {
  const list = readOwnConfessions();
  let changed = false;
  const next = list.map((item) => {
    if (item.id !== id) return item;
    changed = true;
    return { ...item, ...patch };
  });
  if (changed) writeJson(OWN_CONFESSIONS_KEY, next);
}

export function removeOwnConfession(id: string): void {
  writeJson(OWN_CONFESSIONS_KEY, readOwnConfessions().filter((item) => item.id !== id));
}

const SAVED_IDS_KEY = 'saved-ids';

export function readSavedIds(): string[] {
  const list = readJson<unknown>(SAVED_IDS_KEY, []);
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

export function isSavedId(id: string): boolean {
  return readSavedIds().includes(id);
}

export function toggleSavedId(id: string): boolean {
  const current = readSavedIds();
  const exists = current.includes(id);
  const next = exists ? current.filter((item) => item !== id) : [id, ...current].slice(0, 100);
  writeJson(SAVED_IDS_KEY, next);
  return !exists;
}

/** True once the reader has confirmed they are 18 or older. */
export function readAdultOk(): boolean {
  return readJson<boolean>('adult-ok', false);
}

export function writeAdultOk(): void {
  writeJson('adult-ok', true);
}

export interface UserReport {
  id: string;
  confessionId: string;
  number: number;
  category: string;
  categoryAm: string;
  content: string;
  reasonId: string;
  reasonEn: string;
  reasonAm: string;
  note?: string;
  createdAt: string;
}

const USER_REPORTS_KEY = 'user-reports';

export function readUserReports(): UserReport[] {
  const list = readJson<unknown>(USER_REPORTS_KEY, []);
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is UserReport => {
    if (!item || typeof item !== 'object') return false;
    const entry = item as Partial<UserReport>;
    return typeof entry.id === 'string' && typeof entry.confessionId === 'string';
  });
}

export function hasReportedConfession(confessionId: string): boolean {
  return readUserReports().some((item) => item.confessionId === confessionId);
}

export function addUserReport(entry: UserReport): void {
  const list = readUserReports().filter((item) => item.confessionId !== entry.confessionId);
  writeJson(USER_REPORTS_KEY, [entry, ...list].slice(0, 100));
}

const HIDDEN_CONFESSIONS_KEY = 'hidden-confessions';

export function readHiddenConfessionIds(): string[] {
  const list = readJson<unknown>(HIDDEN_CONFESSIONS_KEY, []);
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

export function hideConfessionId(id: string): void {
  const current = readHiddenConfessionIds();
  if (current.includes(id)) return;
  writeJson(HIDDEN_CONFESSIONS_KEY, [id, ...current].slice(0, 200));
}

export function unhideConfessionId(id: string): void {
  const current = readHiddenConfessionIds();
  if (!current.includes(id)) return;
  writeJson(
    HIDDEN_CONFESSIONS_KEY,
    current.filter((item) => item !== id),
  );
}

export interface ComposerDraft {
  text: string;
  categorySlug: string | null;
  updatedAt: string;
}

const COMPOSER_DRAFT_KEY = 'composer-draft';

export function readComposerDraft(): ComposerDraft | null {
  const raw = readJson<unknown>(COMPOSER_DRAFT_KEY, null);
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Partial<ComposerDraft>;
  if (typeof entry.text !== 'string' || !entry.text.trim()) return null;
  return {
    text: entry.text,
    categorySlug: typeof entry.categorySlug === 'string' ? entry.categorySlug : null,
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
  };
}

export function writeComposerDraft(text: string, categorySlug: string | null): void {
  if (!text.trim() && !categorySlug) {
    clearComposerDraft();
    return;
  }
  writeJson(COMPOSER_DRAFT_KEY, {
    text,
    categorySlug,
    updatedAt: new Date().toISOString(),
  });
}

export function clearComposerDraft(): void {
  try {
    localStorage.removeItem(PREFIX + COMPOSER_DRAFT_KEY);
  } catch {
    // ignore
  }
}

/** Removes this device's reading profile, reactions and comments. */
export function clearLocalProfile(): void {
  for (const key of ['avatar', 'avatar-look', 'alias', 'gender', 'reactions', 'comments', 'comment-likes', 'saved-ids']) {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      // Nothing to clear.
    }
  }
}
