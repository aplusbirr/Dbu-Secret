import { readJson, writeJson } from './storage';
import { botMiniAppLink, inTelegram, webApp } from './telegram';

const KEY = 'referral';
const PROGRAM_KEY = 'referral-program';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type Lang = 'en' | 'am';

export interface ReferralProgram {
  enabled: boolean;
  pointsPerReferral: number;
  joinBonus: number;
  sharePoints: number;
  rewardAt: number;
  rewardEn: string;
  rewardAm: string;
}

export interface ReferralState {
  code: string;
  shares: number;
  confirmed: string[];
  points: number;
  via: string | null;
  invitedAt: string | null;
  claimedAt: string | null;
}

export interface ReferralTier {
  at: number;
  mark: string;
  en: string;
  am: string;
}

export const DEFAULT_PROGRAM: ReferralProgram = {
  enabled: true,
  pointsPerReferral: 50,
  joinBonus: 10,
  sharePoints: 2,
  rewardAt: 3,
  rewardEn: 'Campus Insider badge frame + priority review',
  rewardAm: 'የካምፓስ ኢንሳይደር ባጅ ማዕቀፍ + ቅድሚያ ግምገማ',
};

export const REFERRAL_TIERS: ReferralTier[] = [
  { at: 0, mark: 'S', en: 'Quiet starter', am: 'ጸጥተኛ ጀማሪ' },
  { at: 1, mark: 'C', en: 'Connector', am: 'አገናኝ' },
  { at: 3, mark: 'P', en: 'Community pillar', am: 'የማህበረሰብ ምሰሶ' },
  { at: 6, mark: 'L', en: 'Campus legend', am: 'የካምፓስ አፈ ታሪክ' },
];

const PROGRAM_EVENT = 'referral-program-change';

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(max, Math.max(min, n));
}

export function readProgram(): ReferralProgram {
  const stored = readJson<Partial<ReferralProgram>>(PROGRAM_KEY, {});
  return {
    enabled: stored.enabled !== false,
    pointsPerReferral: clampInt(stored.pointsPerReferral, DEFAULT_PROGRAM.pointsPerReferral, 0, 1000),
    joinBonus: clampInt(stored.joinBonus, DEFAULT_PROGRAM.joinBonus, 0, 1000),
    sharePoints: clampInt(stored.sharePoints, DEFAULT_PROGRAM.sharePoints, 0, 100),
    rewardAt: clampInt(stored.rewardAt, DEFAULT_PROGRAM.rewardAt, 1, 50),
    rewardEn: typeof stored.rewardEn === 'string' && stored.rewardEn.trim() ? stored.rewardEn.trim().slice(0, 120) : DEFAULT_PROGRAM.rewardEn,
    rewardAm: typeof stored.rewardAm === 'string' && stored.rewardAm.trim() ? stored.rewardAm.trim().slice(0, 160) : DEFAULT_PROGRAM.rewardAm,
  };
}

export function writeProgram(patch: Partial<ReferralProgram>): ReferralProgram {
  const next = { ...readProgram(), ...patch };
  writeJson(PROGRAM_KEY, next);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PROGRAM_EVENT));
  return readProgram();
}

export function subscribeToProgram(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = () => listener();
  window.addEventListener(PROGRAM_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(PROGRAM_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

function newCode(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  const body = Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('');
  return `DBU-${body}`;
}

function isCode(value: unknown): value is string {
  return typeof value === 'string' && /^DBU-[A-Z0-9]{5}$/.test(value);
}

export function normaliseCode(raw: string): string | null {
  const letters = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = letters.startsWith('DBU') ? letters.slice(3) : letters;
  if (!/^[A-Z0-9]{5}$/.test(body)) return null;
  return `DBU-${body}`;
}

export function pointsFor(state: Pick<ReferralState, 'shares' | 'confirmed' | 'via'>, program: ReferralProgram): number {
  const joined = state.via ? program.joinBonus : 0;
  return joined + state.shares * program.sharePoints + state.confirmed.length * program.pointsPerReferral;
}

function normaliseState(stored: Partial<ReferralState>): ReferralState {
  const code = isCode(stored.code) ? stored.code : newCode();
  const shares = Number.isFinite(stored.shares) ? Math.max(0, Math.floor(stored.shares as number)) : 0;
  const confirmed = Array.isArray(stored.confirmed)
    ? Array.from(new Set(stored.confirmed.filter((entry): entry is string => isCode(entry) && entry !== code)))
    : [];
  const via = isCode(stored.via) && stored.via !== code ? stored.via : null;
  return {
    code,
    shares,
    confirmed,
    points: 0,
    via,
    invitedAt: via ? stored.invitedAt ?? null : null,
    claimedAt: typeof stored.claimedAt === 'string' ? stored.claimedAt : null,
  };
}

export function readReferral(): ReferralState {
  const stored = readJson<Partial<ReferralState>>(KEY, {});
  const state = normaliseState(stored);
  state.points = pointsFor(state, readProgram());
  if (JSON.stringify(stored) !== JSON.stringify(state)) writeJson(KEY, state);
  return state;
}

export function ensureReferralCode(): string {
  return readReferral().code;
}

function persist(next: ReferralState): ReferralState {
  const state = { ...next, points: pointsFor(next, readProgram()) };
  writeJson(KEY, state);
  return state;
}

export function recordShare(): ReferralState {
  const current = readReferral();
  return persist({ ...current, shares: current.shares + 1 });
}

export function applyInvite(
  raw: string,
): { ok: true; state: ReferralState } | { ok: false; reason: 'invalid' | 'own' | 'already' } {
  const code = normaliseCode(raw);
  if (!code) return { ok: false, reason: 'invalid' };
  const current = readReferral();
  if (code === current.code) return { ok: false, reason: 'own' };
  if (current.via === code) return { ok: false, reason: 'already' };
  return { ok: true, state: persist({ ...current, via: code, invitedAt: new Date().toISOString() }) };
}

export function confirmFriend(
  raw: string,
): { ok: true; state: ReferralState; points: number } | { ok: false; reason: 'invalid' | 'own' | 'already' } {
  const code = normaliseCode(raw);
  if (!code) return { ok: false, reason: 'invalid' };
  const current = readReferral();
  if (code === current.code) return { ok: false, reason: 'own' };
  if (current.confirmed.includes(code)) return { ok: false, reason: 'already' };
  const before = current.points;
  const state = persist({ ...current, confirmed: [...current.confirmed, code] });
  return { ok: true, state, points: state.points - before };
}

export function claimReward(program: ReferralProgram): ReferralState {
  const current = readReferral();
  if (current.claimedAt || current.confirmed.length < program.rewardAt) return current;
  return persist({ ...current, claimedAt: new Date().toISOString() });
}

export function captureIncomingReferral(): string | null {
  const startParam = webApp?.initDataUnsafe?.start_param ?? null;
  const search = new URLSearchParams(window.location.search);
  const raw = startParam?.replace(/^ref[_-]?/i, '') ?? search.get('ref') ?? search.get('start') ?? '';
  const code = raw ? normaliseCode(raw) : null;
  if (!code) return null;
  if (readReferral().via) return null;
  const result = applyInvite(code);
  return result.ok ? code : null;
}

export function tierFor(referrals: number): { current: ReferralTier; next: ReferralTier | null } {
  let current: ReferralTier = { at: 0, mark: 'S', en: 'Quiet starter', am: 'ጸጥተኛ ጀማሪ' };
  let next: ReferralTier | null = null;
  for (const tier of REFERRAL_TIERS) {
    if (referrals >= tier.at) current = tier;
    else if (!next) next = tier;
  }
  return { current, next };
}

export function inviteLink(code: string): string {
  if (inTelegram) return botMiniAppLink(`ref_${code}`);
  if (typeof window === 'undefined') return botMiniAppLink(`ref_${code}`);
  const url = new URL(window.location.href);
  url.hash = '';
  url.search = `?ref=${encodeURIComponent(code)}`;
  return url.toString();
}

export function inviteMessage(code: string, lang: Lang): string {
  return lang === 'am'
    ? `DBU Secret አንብቤያለሁ — ስም ሳይገለጽ የሚነገር እውነት። በኮዴ ተቀላቀል፡ ${code}`
    : `I read DBU Secret (@dbusecretbot) — honest posts, no names. Join me with my invite code ${code}.`;
}

export function inviteText(code: string, lang: Lang): string {
  return `${inviteMessage(code, lang)} — ${inviteLink(code)}`;
}
