import { FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_BOT_MENU_CONFIG,
  validateBotMenuConfig,
  type BotMenuButton,
  type BotMenuButtonId,
  type BotMenuConfig,
} from '@dbu/shared';
import {
  BotIcon,
  ChatIcon,
  GlobeIcon,
  LogoutIcon,
  MoreIcon,
  ProfileIcon,
  RefreshIcon,
  SectionIcon,
} from './icons';
import { API, AdminSearchField, KindBadge, LOOKUP_REASONS, initialsOf, padNum, relTime } from './shared';
import { ConfessionReplies, RepliesSection } from './Replies';
import { AUTO_POST_COPY, AutoPostSection, autoPostLine } from './AutoPost';
import { BotAdminsSection } from './BotAdmins';
import { CleanupSection } from './Cleanup';
import {
  BlanksWarning,
  BotMenuPreview,
  BotMenuStyles,
  DraftsPanel,
  TelegramPreview,
  TemplatePicker,
  outreachCopy,
  useBroadcastDrafts,
  type BroadcastDraft,
} from './Outreach';
import { fillTemplate, findBlanks, type BroadcastTemplate } from './outreachData';
import { canOpenSection as roleCanOpen, readConsoleLink, withoutConsoleLink, type ConsoleSection } from './consoleLinks';

type Lang = 'en' | 'am';
type Section = ConsoleSection;
type NavGroupId = 'moderation' | 'people' | 'outreach';

/** How the console's pages are grouped in the sidebar. */
const NAV_GROUPS: { id: NavGroupId; sections: Section[] }[] = [
  { id: 'moderation', sections: ['overview', 'queue', 'reports', 'history', 'replies', 'autopost', 'cleanup'] },
  { id: 'people', sections: ['users', 'bot-admins', 'staff'] },
  { id: 'outreach', sections: ['broadcast', 'buttons'] },
];
type QueueFilter = 'queue' | 'reported';
type ReportsFilter = 'open' | 'resolved';
type BroadcastAudience = 'all' | 'en' | 'am';

interface BroadcastCounts {
  all: number;
  en: number;
  am: number;
}

interface BroadcastResult {
  targeted: number;
  sent: number;
  failed: number;
}

interface BroadcastProgress extends BroadcastResult {
  processed: number;
}

interface BroadcastBatchResponse extends BroadcastProgress {
  ok: boolean;
  nextCursor: string | null;
  done: boolean;
  error?: { message?: string };
}

interface AdminProfile {
  id: string;
  username: string;
  role: string;
}

type UserKind = 'all' | 'telegram' | 'web';

/** Confessions one account sent, by outcome. */
interface PostTally {
  total: number;
  published: number;
  rejected: number;
  removed: number;
  waiting: number;
}

/**
 * kind "telegram": verified by Telegram (the Mini App's signed data or the bot).
 * kind "web": a plain browser with a random device ID, so nobody vouches for it.
 */
interface ManagedUser {
  id: string;
  kind: 'telegram' | 'web';
  /** Only for Telegram accounts; a web visitor's number is a hash of its device ID. */
  telegramId: string | null;
  /** What Telegram last signed about the account (admins only); null until the person uses the Mini App. */
  username: string | null;
  name: string | null;
  language: string;
  /** Reactions their published confessions have received. */
  reactions: number;
  isBanned: boolean;
  createdAt: string;
  lastSubmitAt: string | null;
  posts: PostTally;
}

/** What Telegram tells the bot about an account. Fetched only when an admin asks, and audit-logged. */
type TelegramAccount =
  | {
      telegramId: string;
      reachable: true;
      firstName: string;
      lastName: string | null;
      username: string | null;
      bio: string | null;
      photo: string | null;
    }
  | { telegramId: string; reachable: false; reason: 'not_started' | 'blocked' | 'deleted' | 'unavailable' };

/** A message an admin is writing to one person, delivered through the bot. */
interface BotMessageDraft {
  text: string;
  status: 'editing' | 'sending' | 'failed';
  note?: string;
}
type AccountLookup =
  | { status: 'loading' }
  | { status: 'done'; account: TelegramAccount }
  | { status: 'error'; message: string };

interface StaffAccount {
  id: string;
  username: string;
  role: string;
  isActive: boolean;
  createdAt: string;
}

interface StaffActivity {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
  admin: { username: string } | null;
}

interface ActivityDay {
  day: string;
  dayAm: string;
  value: number;
  approved: number;
  rejected: number;
}

interface TopicMixItem {
  slug: string;
  nameEn: string;
  nameAm: string;
  count: number;
}

interface Summary {
  users: number;
  confessions: number;
  published: number;
  pending: number;
  rejected: number;
  openReports: number;
  submissions24h: number;
  activity7d?: ActivityDay[];
  topicMix?: TopicMixItem[];
}

interface CategoryRef {
  slug: string;
  nameEn: string;
  nameAm: string;
}

interface QueueMedia {
  type: 'image' | 'video';
  mime: string;
  size?: number;
  /** Signed direct link to the file in storage; absent when the API stores files on disk. */
  url?: string;
}

/** The sender's track record. The API never sends who they are. */
interface AuthorSummary {
  source: 'telegram' | 'web';
  joinedAt: string;
  banned: boolean;
  posts: PostTally;
  /** Only admins get this: which Telegram account sent the post. */
  identity?: { userId: string; username: string | null; name: string | null; telegramId: string; reactions: number };
}

interface QueueItem {
  id: string;
  confessionNumber?: number | null;
  content: string;
  language: string;
  status: string;
  moderatorNote?: string | null;
  createdAt: string;
  openReports?: number;
  media?: QueueMedia | null;
  author?: AuthorSummary | null;
  category?: CategoryRef | null;
}

interface ReportItem {
  id: string;
  confessionId: string;
  reason: string;
  details?: string | null;
  status: string;
  createdAt: string;
  resolvedAt?: string | null;
  confession?: {
    id: string;
    confessionNumber: number | null;
    content: string;
    status: string;
    category?: CategoryRef | null;
  } | null;
}

interface HistoryItem {
  id: string;
  confessionNumber: number | null;
  content: string;
  status: string;
  moderatorNote?: string | null;
  rejectionReason?: string | null;
  updatedAt: string;
  category?: CategoryRef | null;
  media?: QueueMedia | null;
  /** Replies people can still see. */
  _count?: { comments: number };
}

interface AdminNotification {
  id: string;
  kind: 'submission' | 'report';
  targetId: string;
  title: string;
  body: string;
  at: string;
  unread: boolean;
}

interface HomeHeroConfig {
  visible: boolean;
  showStats: boolean;
  showPrompts: boolean;
  fontFamily: 'fraunces' | 'jakarta' | 'georgia' | 'system';
  fontSize: 'small' | 'medium' | 'large';
  en: { eyebrow: string; headline: string; emphasis: string; body: string; cta: string; assure: string };
  am: { eyebrow: string; headline: string; emphasis: string; body: string; cta: string; assure: string };
  prompts: unknown[];
}

const TOKEN_KEY = 'dbu-admin-jwt';
const THEME_KEY = 'dbu-admin-theme';
const LANG_KEY = 'dbu-admin-lang';
const READ_KEY = 'dbu-admin-notif-read';
const SOUND_KEY = 'dbu-admin-sound';
const POLL_MS = 15000;

const REJECT_REASONS = [
  { id: 'identifies', en: 'Identifies someone', am: 'ማንነት ይገልጻል' },
  { id: 'harmful', en: 'Harmful or abusive', am: 'ጎጂ ወይም ስድብ' },
  { id: 'spam', en: 'Spam or advertising', am: 'ስፓም ወይም ማስታወቂያ' },
  { id: 'offtopic', en: 'Off-topic', am: 'ከርዕስ ውጪ' },
  { id: 'duplicate', en: 'Duplicate submission', am: 'ተደጋጋሚ ልጥፍ' },
];

const ADJECTIVES = ['Quiet', 'Amber', 'Gentle', 'Brave', 'Golden', 'Curious', 'Steady', 'Patient', 'Solar', 'Lunar'];
const NOUNS = ['Cedar', 'Lark', 'River', 'Owl', 'Falcon', 'Meadow', 'Acacia', 'Lantern', 'Fox', 'Dove'];
const AVATAR_TONES = ['#245d43', '#2b5eb3', '#b83d63', '#6f49b8', '#9e6514', '#2f7d6e', '#4b6cb7'];

function personaFor(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const adj = ADJECTIVES[Math.abs(h) % ADJECTIVES.length] ?? 'Quiet';
  const noun = NOUNS[Math.abs(h >> 8) % NOUNS.length] ?? 'Cedar';
  const color = AVATAR_TONES[Math.abs(h >> 16) % AVATAR_TONES.length] ?? '#245d43';
  return { name: `${adj} ${noun}`, initials: `${adj[0]}${noun[0]}`, color };
}

/* Day-month-year with a named month, so 4 Dec is never misread as 12 April. */
function shortDate(iso: string, am: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(am ? 'am-ET' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fullDateTime(iso: string, am: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(am ? 'am-ET' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/* Relative time for the last week, a plain date after that. */
function whenLabel(iso: string, am: boolean): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '—';
  return Date.now() - then < 7 * 24 * 60 * 60 * 1000 ? relTime(iso, am) : shortDate(iso, am);
}

/* Served from the admin public dir, so it resolves under /admin/ in dev and production. */
const LOGO_SRC = `${import.meta.env.BASE_URL}brand/dbu-secret-logo.png`;

const STATUS_LABELS: Record<string, { en: string; am: string }> = {
  pending: { en: 'New', am: 'አዲስ' },
  under_review: { en: 'In review', am: 'በግምገማ ላይ' },
  revision_requested: { en: 'Revision requested', am: 'ማስተካከያ ተጠይቋል' },
  approved: { en: 'Approved', am: 'ጸድቋል' },
  published: { en: 'Published', am: 'ታትሟል' },
  rejected: { en: 'Rejected', am: 'ውድቅ' },
  removed: { en: 'Removed', am: 'ተወግዷል' },
  open: { en: 'Open', am: 'ክፍት' },
  reviewing: { en: 'Reviewing', am: 'በግምገማ ላይ' },
  resolved: { en: 'Resolved', am: 'ተፈቷል' },
  dismissed: { en: 'Dismissed', am: 'ተሰናብቷል' },
};

const REPORT_REASON_LABELS: Record<string, { en: string; am: string }> = {
  harassment: { en: 'Harassment', am: 'ትንኮሳ' },
  hate_speech: { en: 'Hate speech', am: 'የጥላቻ ንግግር' },
  privacy_violation: { en: 'Identifies someone', am: 'ማንነት ይገልጻል' },
  impersonation: { en: 'Impersonation', am: 'ማስመሰል' },
  self_harm: { en: 'Self-harm risk', am: 'ራስን የመጉዳት ስጋት' },
  other: { en: 'Other', am: 'ሌላ' },
};

function statusLabel(status: string, am: boolean): string {
  const entry = STATUS_LABELS[status];
  return entry ? (am ? entry.am : entry.en) : status.replace(/_/g, ' ');
}

function reasonLabel(reason: string, am: boolean): string {
  const entry = REPORT_REASON_LABELS[reason];
  return entry ? (am ? entry.am : entry.en) : reason.replace(/_/g, ' ');
}

/* Audit-log action codes written by apps/api (auditLog.action), in plain words. */
const ACTION_LABELS: Record<string, { en: string; am: string }> = {
  publish: { en: 'Confession published', am: 'ኑዛዜ ታትሟል' },
  publish_confession: { en: 'Confession published', am: 'ኑዛዜ ታትሟል' },
  reject: { en: 'Confession rejected', am: 'ኑዛዜ ውድቅ ተደርጓል' },
  reject_confession: { en: 'Confession rejected', am: 'ኑዛዜ ውድቅ ተደርጓል' },
  request_revision: { en: 'Revision requested', am: 'ማስተካከያ ተጠይቋል' },
  request_confession_revision: { en: 'Revision requested', am: 'ማስተካከያ ተጠይቋል' },
  dismiss_report: { en: 'Report dismissed', am: 'ሪፖርት ተዘግቷል' },
  remove_reported_confession: { en: 'Reported post removed', am: 'ሪፖርት የተደረገ ልጥፍ ተወግዷል' },
  ban_user: { en: 'User banned', am: 'ተጠቃሚ ታግዷል' },
  unban_user: { en: 'Ban lifted', am: 'እገዳ ተነስቷል' },
  ban_sender: { en: 'Sender of a post banned', am: 'የልጥፍ ላኪ ታግዷል' },
  unban_sender: { en: 'Sender’s ban lifted', am: 'የላኪው እገዳ ተነስቷል' },
  view_telegram_account: { en: 'Telegram account looked up', am: 'የቴሌግራም መለያ ታይቷል' },
  view_comments: { en: 'Replies list viewed', am: 'የምላሾች ዝርዝር ታይቷል' },
  view_confession_comments: { en: 'Replies on a confession viewed', am: 'የኑዛዜ ምላሾች ታይተዋል' },
  remove_comment: { en: 'Reply removed', am: 'ምላሽ ተወግዷል' },
  remove_confession: { en: 'Confession deleted', am: 'ኑዛዜ ተሰርዟል' },
  create_broadcast_draft: { en: 'Broadcast draft saved', am: 'የመልእክት ረቂቅ ተቀምጧል' },
  update_broadcast_draft: { en: 'Broadcast draft edited', am: 'የመልእክት ረቂቅ ተስተካክሏል' },
  delete_broadcast_draft: { en: 'Broadcast draft deleted', am: 'የመልእክት ረቂቅ ተሰርዟል' },
  message_user: { en: 'Message sent to a user', am: 'ለተጠቃሚ መልእክት ተልኳል' },
  create_admin: { en: 'Staff account created', am: 'የሰራተኛ አካውንት ተፈጥሯል' },
  activate_admin: { en: 'Staff account activated', am: 'የሰራተኛ አካውንት ነቅቷል' },
  deactivate_admin: { en: 'Staff account deactivated', am: 'የሰራተኛ አካውንት ቦዝኗል' },
  change_admin_role: { en: 'Staff role changed', am: 'የሰራተኛ ሚና ተቀይሯል' },
  reset_admin_password: { en: 'Staff password reset', am: 'የሰራተኛ የይለፍ ቃል ተቀይሯል' },
  create_bot_admin: { en: 'Bot admin added', am: 'የቦት አስተዳዳሪ ተጨምሯል' },
  update_bot_admin: { en: 'Bot admin updated', am: 'የቦት አስተዳዳሪ ተዘምኗል' },
  activate_bot_admin: { en: 'Bot admin activated', am: 'የቦት አስተዳዳሪ ነቅቷል' },
  deactivate_bot_admin: { en: 'Bot admin paused', am: 'የቦት አስተዳዳሪ ቆሟል' },
  remove_bot_admin: { en: 'Bot admin removed', am: 'የቦት አስተዳዳሪ ተወግዷል' },
  create_bot_admin_invite: { en: 'Bot admin invite created', am: 'የቦት አስተዳዳሪ ግብዣ ተፈጥሯል' },
};

function actionLabel(action: string, am: boolean): string {
  const entry = ACTION_LABELS[action];
  if (entry) return am ? entry.am : entry.en;
  const words = action.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const ROLE_LABELS: Record<string, { en: string; am: string }> = {
  super_admin: { en: 'Super admin', am: 'ዋና አስተዳዳሪ' },
  admin: { en: 'Admin', am: 'አስተዳዳሪ' },
  moderator: { en: 'Moderator', am: 'ገምጋሚ' },
};

function roleLabel(role: string, am: boolean): string {
  const entry = ROLE_LABELS[role];
  return entry ? (am ? entry.am : entry.en) : role.replace(/_/g, ' ');
}

/* Replaces the 🚩 / 🛎️ emoji, which render inconsistently across systems. */
function KindIcon({ kind }: { kind: 'report' | 'submission' }) {
  return kind === 'report' ? (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 21V4" />
      <path d="M5 4h12l-2.5 4.5L17 13H5" />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 13l2.6-7.2A1.5 1.5 0 0 1 7 4.8h10a1.5 1.5 0 0 1 1.4 1L21 13v5.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z" />
      <path d="M3 13h5l1.5 2.5h5L16 13h5" />
    </svg>
  );
}

function ThemeIcon({ theme }: { theme: 'light' | 'dark' }) {
  return theme === 'light' ? (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function playAlertChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.11);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.23);
  } catch {
    // Ignore autoplay blocks
  }
}

const MEDIA_FORMATS: Record<string, string> = {
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'video/mp4': 'MP4',
  'video/webm': 'WebM',
};

function formatBytes(bytes: number | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/*
 * The photo or video sent with a confession, shown in full straight away.
 * With object storage the queue carries a signed link that stays the same for
 * the hour; without it (local development) the file is fetched with the staff
 * token instead.
 */
function Attachment({
  id,
  media,
  token,
  lang,
  size = 'card',
}: {
  id: string;
  media: QueueMedia;
  token: string;
  lang: Lang;
  size?: 'card' | 'review';
}) {
  const am = lang === 'am';
  const hasLink = Boolean(media.url);
  // Keep the first link. Each poll brings a link to the same file, and swapping
  // it in would restart a video that is playing.
  const [src, setSrc] = useState<string | null>(media.url ?? null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [shape, setShape] = useState<{ width: number; height: number; duration?: number } | null>(null);
  const latestLink = useRef(media.url);
  latestLink.current = media.url;

  useEffect(() => {
    if (hasLink) return undefined;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    setFailed(false);
    setSrc(null);
    fetch(`${API}/confessions/${encodeURIComponent(id)}/media`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [hasLink, id, token, attempt]);

  const onMediaError = () => {
    // The link may have expired while the page sat open: try the newest one once.
    if (latestLink.current && latestLink.current !== src) {
      setSrc(latestLink.current);
      return;
    }
    setFailed(true);
  };

  const retry = () => {
    setFailed(false);
    if (latestLink.current) setSrc(latestLink.current);
    setAttempt((n) => n + 1);
  };

  const isImage = media.type === 'image';
  const facts = [
    isImage ? (am ? 'ፎቶ' : 'Photo') : am ? 'ቪዲዮ' : 'Video',
    MEDIA_FORMATS[media.mime] ?? media.mime,
    formatBytes(media.size),
    shape ? `${shape.width}×${shape.height}` : null,
    shape?.duration ? formatDuration(shape.duration) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <figure className="att" data-size={size} data-kind={media.type}>
      <div className="att-frame">
        {failed ? (
          <div className="att-state" role="status">
            <span>{am ? 'ፋይሉን መጫን አልተቻለም።' : 'This attachment could not be loaded.'}</span>
            <button type="button" className="mod-media-toggle" onClick={retry}>
              {am ? 'እንደገና ሞክር' : 'Try again'}
            </button>
          </div>
        ) : !src ? (
          <div className="att-state" aria-busy="true">
            {am ? 'ፋይሉ በመጫን ላይ…' : 'Loading attachment…'}
          </div>
        ) : isImage ? (
          <a
            className="att-zoom"
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={am ? 'ፎቶውን በሙሉ መጠን ክፈት' : 'Open the photo at full size'}
          >
            <img
              key={attempt}
              src={src}
              alt={am ? 'ከዚህ ምስጢር ጋር የተላከ ፎቶ' : 'Photo sent with this confession'}
              loading={size === 'card' ? 'lazy' : 'eager'}
              decoding="async"
              onLoad={(event) =>
                setShape({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
              }
              onError={onMediaError}
            />
          </a>
        ) : (
          <video
            key={attempt}
            src={src}
            controls
            playsInline
            preload="metadata"
            aria-label={am ? 'ከዚህ ምስጢር ጋር የተላከ ቪዲዮ' : 'Video sent with this confession'}
            onLoadedMetadata={(event) => {
              const video = event.currentTarget;
              setShape({
                width: video.videoWidth,
                height: video.videoHeight,
                duration: Number.isFinite(video.duration) ? video.duration : undefined,
              });
            }}
            onError={onMediaError}
          />
        )}
      </div>
      <figcaption className="att-info">
        <span>{facts}</span>
        {src && !failed && (
          <a href={src} target="_blank" rel="noopener noreferrer">
            {am ? 'በሙሉ መጠን ክፈት ↗' : 'Open original ↗'}
          </a>
        )}
      </figcaption>
    </figure>
  );
}

/* Telegram accounts are verified by Telegram; a web visitor is a browser nobody vouches for. */
function senderLine(author: AuthorSummary, am: boolean): string {
  const joined = am ? `${shortDate(author.joinedAt, am)} ተቀላቅሏል` : `joined ${shortDate(author.joinedAt, am)}`;
  const { total, published, rejected, removed, waiting } = author.posts;
  if (total <= 1) return [joined, am ? 'የመጀመሪያ ልጥፍ' : 'first post'].join(' · ');
  const parts = [
    published > 0 ? (am ? `${published} ታትመዋል` : `${published} published`) : null,
    rejected > 0 ? (am ? `${rejected} ውድቅ` : `${rejected} rejected`) : null,
    removed > 0 ? (am ? `${removed} ተወግደዋል` : `${removed} removed`) : null,
    waiting > 1 ? (am ? `${waiting} በመጠባበቅ ላይ` : `${waiting} waiting`) : null,
  ].filter(Boolean);
  const history = am ? `${total} ልጥፎች` : `${total} posts`;
  return [joined, parts.length ? `${history} (${parts.join(am ? '፣ ' : ', ')})` : history].join(' · ');
}

/* The facts a moderator weighs besides the text and the attachment. Admins also get the sender ban. */
function PostFacts({
  item,
  lang,
  onSenderBan,
  senderBanBusy = false,
  senderTools,
}: {
  item: QueueItem;
  lang: Lang;
  onSenderBan?: () => void;
  senderBanBusy?: boolean;
  senderTools?: ReactNode;
}) {
  const am = lang === 'am';
  const characters = [...item.content].length;
  const words = item.content.trim().split(/\s+/).filter(Boolean).length;
  const author = item.author;
  const troubled = Boolean(author && (author.banned || author.posts.rejected > 0 || author.posts.removed > 0));
  return (
    <dl className="post-facts">
      <div>
        <dt>{am ? 'መለያ ቁጥር' : 'Reference'}</dt>
        <dd className="post-facts-mono">{item.id.slice(0, 8).toUpperCase()}</dd>
      </div>
      <div>
        <dt>{am ? 'የተላከበት ጊዜ' : 'Submitted'}</dt>
        <dd>
          <time dateTime={item.createdAt}>{fullDateTime(item.createdAt, am)}</time>
        </dd>
      </div>
      <div>
        <dt>{am ? 'ርዝመት' : 'Length'}</dt>
        <dd>{am ? `${characters} ፊደላት · ${words} ቃላት` : `${characters} characters · ${words} words`}</dd>
      </div>
      {author && (
        <div className="post-facts-wide post-facts-sender">
          <dt>{author.identity ? (am ? 'ላኪ (ለአስተዳዳሪዎች ብቻ)' : 'Sender (admins only)') : am ? 'ላኪ (ማንነቱ አይታይም)' : 'Sender (identity hidden)'}</dt>
          <dd data-warn={troubled}>
            <KindBadge kind={author.source} am={am} />
            {author.banned && <span className="post-facts-badge">{am ? 'ታግዷል' : 'Banned'}</span>}
            {senderLine(author, am)}
          </dd>
          {senderTools}
          {onSenderBan && (
            <button
              type="button"
              className="post-facts-action"
              data-danger={!author.banned}
              disabled={senderBanBusy}
              onClick={onSenderBan}
            >
              {author.banned ? (am ? 'የላኪውን እገዳ አንሳ' : 'Lift sender’s ban') : am ? 'ላኪውን አግድ' : 'Ban sender'}
            </button>
          )}
        </div>
      )}
      {item.moderatorNote && (
        <div className="post-facts-wide">
          <dt>{am ? 'የአወያይ ማስታወሻ' : 'Moderator note'}</dt>
          <dd>{item.moderatorNote}</dd>
        </div>
      )}
    </dl>
  );
}

function postsSummary(posts: PostTally, am: boolean): string {
  if (posts.total === 0) return am ? 'ገና አልላከም' : 'none yet';
  const parts = [
    posts.published > 0 ? (am ? `${posts.published} ታትመዋል` : `${posts.published} published`) : null,
    posts.rejected > 0 ? (am ? `${posts.rejected} ውድቅ` : `${posts.rejected} rejected`) : null,
    posts.removed > 0 ? (am ? `${posts.removed} ተወግደዋል` : `${posts.removed} removed`) : null,
    posts.waiting > 0 ? (am ? `${posts.waiting} በመጠባበቅ ላይ` : `${posts.waiting} waiting`) : null,
  ].filter(Boolean);
  return `${posts.total} (${parts.join(am ? '፣ ' : ', ')})`;
}


/* Who is behind a Telegram account, as Telegram describes it to the bot. Shown only after an admin asks. */
function TelegramAccountPanel({
  id,
  lookup,
  am,
  onRetry,
}: {
  id: string;
  lookup: AccountLookup;
  am: boolean;
  onRetry: () => void;
}) {
  const auditNote = am ? 'ይህ ፍለጋ በኦዲት መዝገብ ተመዝግቧል።' : 'This lookup is recorded in the audit log.';
  const retry = (
    <button type="button" className="pill-btn tg-account-open" onClick={onRetry}>
      {am ? 'እንደገና ሞክር' : 'Try again'}
    </button>
  );

  if (lookup.status === 'loading') {
    return (
      <div id={id} className="tg-account" data-state="loading" role="status">
        <span className="tg-account-photo" aria-hidden="true" />
        <span className="tg-account-wait">{am ? 'ቴሌግራምን በመጠየቅ ላይ…' : 'Asking Telegram…'}</span>
      </div>
    );
  }
  if (lookup.status === 'error') {
    return (
      <div id={id} className="tg-account" data-state="error" role="alert">
        <p className="tg-account-note">{lookup.message}</p>
        {retry}
      </div>
    );
  }

  const account = lookup.account;
  const appLink = `tg://user?id=${encodeURIComponent(account.telegramId)}`;
  if (!account.reachable) {
    return (
      <div id={id} className="tg-account" data-state="unreachable">
        <div className="tg-account-body">
          <p className="tg-account-note">{LOOKUP_REASONS[account.reason][am ? 'am' : 'en']}</p>
          <small className="tg-account-audit">{auditNote}</small>
        </div>
        {account.reason === 'unavailable' ? (
          retry
        ) : account.reason !== 'deleted' ? (
          <a className="pill-btn tg-account-open" href={appLink}>
            {am ? 'በቴሌግራም መተግበሪያ ሞክር' : 'Try in the Telegram app'}
          </a>
        ) : null}
      </div>
    );
  }

  const name = [account.firstName, account.lastName].filter(Boolean).join(' ').trim();
  return (
    <div id={id} className="tg-account" data-state="found">
      {account.photo ? (
        <img
          className="tg-account-photo"
          src={account.photo}
          alt={am ? 'የቴሌግራም መገለጫ ፎቶ' : 'Telegram profile photo'}
          width={52}
          height={52}
        />
      ) : (
        <span className="tg-account-photo" aria-hidden="true">{initialsOf(name)}</span>
      )}
      <div className="tg-account-body">
        <strong className="tg-account-name">{name || (am ? 'ስም የለም' : 'No name')}</strong>
        <span className="tg-account-handle">
          {account.username ? `@${account.username}` : am ? 'ይፋዊ የተጠቃሚ ስም የለውም' : 'No public username'}
        </span>
        {account.bio && <p className="tg-account-bio">{account.bio}</p>}
        <small className="tg-account-audit">{auditNote}</small>
      </div>
      {account.username ? (
        <a
          className="pill-btn tg-account-open"
          href={`https://t.me/${encodeURIComponent(account.username)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {am ? 'በቴሌግራም ክፈት' : 'Open in Telegram'} <span aria-hidden="true">↗</span>
        </a>
      ) : (
        <a className="pill-btn tg-account-open" href={appLink}>
          {am ? 'በቴሌግራም መተግበሪያ ሞክር' : 'Try in the Telegram app'}
        </a>
      )}
    </div>
  );
}

export default function App() {
  const initialParams = new URLSearchParams(window.location.search);
  const paramTheme = initialParams.get('theme');
  const paramLang = initialParams.get('lang');
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(TOKEN_KEY));
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (paramTheme === 'dark' || paramTheme === 'light') return paramTheme;
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  });
  const [lang, setLang] = useState<Lang>(() => {
    if (paramLang === 'am' || paramLang === 'en') return paramLang;
    return localStorage.getItem(LANG_KEY) === 'am' ? 'am' : 'en';
  });
  /* Memoized handlers read the current language from here, so their toasts follow a language switch. */
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [section, setSection] = useState<Section>('overview');
  const [sectionRefresh, setSectionRefresh] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreCardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    moreCardRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [moreOpen]);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('queue');
  const [reportsFilter, setReportsFilter] = useState<ReportsFilter>('open');
  const [selectedDay, setSelectedDay] = useState(6);

  const [summary, setSummary] = useState<Summary | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [openReports, setOpenReports] = useState<ReportItem[]>([]);
  const [resolvedReports, setResolvedReports] = useState<ReportItem[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [managedUsers, setManagedUsers] = useState<ManagedUser[]>([]);
  const [managedUsersTotal, setManagedUsersTotal] = useState(0);
  const [usersSearch, setUsersSearch] = useState('');
  const [usersStatus, setUsersStatus] = useState<'all' | 'active' | 'banned'>('all');
  const [usersKind, setUsersKind] = useState<UserKind>('all');
  const [userCounts, setUserCounts] = useState<{ telegram: number; web: number } | null>(null);
  const [usersPage, setUsersPage] = useState(1);
  const [usersLoading, setUsersLoading] = useState(false);
  /* Telegram accounts an admin asked to see, by user id. They disappear with their row. */
  const [accountLookups, setAccountLookups] = useState<Record<string, AccountLookup>>({});
  const [senderBanBusy, setSenderBanBusy] = useState(false);
  /* The History card whose replies are open, and the confession being deleted. */
  const [openRepliesId, setOpenRepliesId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  /* Messages being written to people through the bot, by user id. */
  const [botMessages, setBotMessages] = useState<Record<string, BotMessageDraft>>({});
  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>([]);
  const [staffActivity, setStaffActivity] = useState<StaffActivity[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffUsername, setStaffUsername] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffPasswordVisible, setStaffPasswordVisible] = useState(false);
  const [staffRole, setStaffRole] = useState<'moderator' | 'admin'>('moderator');
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffBusyId, setStaffBusyId] = useState<string | null>(null);
  const [staffCredentials, setStaffCredentials] = useState<{ username: string; password: string; role: string } | null>(null);
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetPasswordVisible, setResetPasswordVisible] = useState(false);
  const [broadcastCounts, setBroadcastCounts] = useState<BroadcastCounts | null>(null);
  const [broadcastAudience, setBroadcastAudience] = useState<BroadcastAudience>('all');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastConfirmed, setBroadcastConfirmed] = useState(false);
  const [broadcastLoading, setBroadcastLoading] = useState(false);
  const [broadcastSending, setBroadcastSending] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<BroadcastResult | null>(null);
  const [broadcastProgress, setBroadcastProgress] = useState<BroadcastProgress | null>(null);
  const [botMenuConfig, setBotMenuConfig] = useState<BotMenuConfig>(DEFAULT_BOT_MENU_CONFIG);
  const [botMenuLoading, setBotMenuLoading] = useState(false);
  const [botMenuSaving, setBotMenuSaving] = useState(false);
  /* The bot menu as last loaded from or saved to the server, to spot unsaved edits. */
  const [botMenuSaved, setBotMenuSaved] = useState<BotMenuConfig>(DEFAULT_BOT_MENU_CONFIG);
  /* The saved draft the broadcast form was opened from, as last saved. */
  const [openDraft, setOpenDraft] = useState<BroadcastDraft | null>(null);

  const [search, setSearch] = useState('');
  const [overviewSearch, setOverviewSearch] = useState('');
  const [reportsSearch, setReportsSearch] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState<'all' | 'published' | 'rejected' | 'removed'>('all');
  const [reactionBoostKind, setReactionBoostKind] = useState('like');
  const [reactionBoostCount, setReactionBoostCount] = useState<Record<string, string>>({});
  const [reactionBoostSaving, setReactionBoostSaving] = useState<string | null>(null);
  const [staffSearch, setStaffSearch] = useState('');
  const [buttonsSearch, setButtonsSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'oldest' | 'reported'>('oldest');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<QueueItem | null>(null);
  const [reviewIntent, setReviewIntent] = useState<{ id: string; action: 'publish' | 'reject' } | null>(null);
  const [rejectTarget, setRejectTarget] = useState<QueueItem[] | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [liveSync, setLiveSync] = useState(true);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [soundOn, setSoundOn] = useState<boolean>(() => localStorage.getItem(SOUND_KEY) !== '0');
  const [desktopPerm, setDesktopPerm] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'denied',
  );
  const [readIds, setReadIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(READ_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* Auto-post: null until loaded. The Queue shows it to every staff role; only admins can change it. */
  const [autoPublish, setAutoPublish] = useState<boolean | null>(null);
  const [autoPublishSaving, setAutoPublishSaving] = useState(false);
  const [autoPublishError, setAutoPublishError] = useState<string | null>(null);
  const [communityStats, setCommunityStats] = useState<{ enabled: boolean; count: number; hourlyIncrease: number; realCount: number } | null>(null);
  const [hourlyIncreaseDraft, setHourlyIncreaseDraft] = useState(0);
  const [communityCountDraft, setCommunityCountDraft] = useState('');
  const [communityStatsSaving, setCommunityStatsSaving] = useState(false);
  const [communityStatsError, setCommunityStatsError] = useState<string | null>(null);
  const [homeHero, setHomeHero] = useState<HomeHeroConfig | null>(null);
  const [homeHeroSaving, setHomeHeroSaving] = useState(false);
  const [homeHeroError, setHomeHeroError] = useState<string | null>(null);

  const seenQueueRef = useRef<Set<string> | null>(null);
  const seenReportsRef = useRef<Set<string> | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const notifBoxRef = useRef<HTMLDivElement>(null);
  const broadcastAbortRef = useRef<AbortController | null>(null);
  const pendingReviewIdRef = useRef<string | null>(initialParams.get('review'));
  const pendingReviewActionRef = useRef<'publish' | 'reject' | null>(
    initialParams.get('reviewAction') === 'publish' || initialParams.get('reviewAction') === 'reject'
      ? initialParams.get('reviewAction') as 'publish' | 'reject'
      : null,
  );
  /* A page opened from a bot button (?section=…), applied once the staff member's role is known. */
  const pendingLinkRef = useRef(readConsoleLink(window.location.search));
  /* The writer an alert's "Their replies" button asked for, until the Replies page is left. */
  const [linkWriter, setLinkWriter] = useState<{ id: string; title: string } | null>(null);
  const headerObserverRef = useRef<ResizeObserver | null>(null);

  // The header grows when its controls wrap onto a second row. The sticky bulk-action bar
  // reads --admin-header-h so it always sits just below the header instead of under it.
  const headerRef = useCallback((el: HTMLElement | null) => {
    headerObserverRef.current?.disconnect();
    headerObserverRef.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--admin-header-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    });
    observer.observe(el);
    headerObserverRef.current = observer;
  }, []);

  useEffect(() => {
    document.documentElement.dataset.scheme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
  }, [lang]);

  useEffect(() => {
    localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0');
  }, [soundOn]);

  useEffect(() => {
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(readIds.slice(-200)));
    } catch {
      // Ignore
    }
  }, [readIds]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  const signOut = useCallback(() => {
    broadcastAbortRef.current?.abort();
    broadcastAbortRef.current = null;
    sessionStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setAdminProfile(null);
    setSummary(null);
    setQueue([]);
    setOpenReports([]);
    setResolvedReports([]);
    setHistory([]);
    setManagedUsers([]);
    setManagedUsersTotal(0);
    setUserCounts(null);
    setMoreOpen(false);
    setAccountLookups({});
    setBotMessages({});
    setStaffAccounts([]);
    setStaffActivity([]);
    setStaffCredentials(null);
    setResetTargetId(null);
    setResetPasswordValue('');
    setBroadcastCounts(null);
    setBroadcastProgress(null);
    setBroadcastResult(null);
    setOpenDraft(null);
    setSection('overview');
    seenQueueRef.current = null;
    seenReportsRef.current = null;
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          if (!active) return;
          signOut();
          return;
        }
        if (!res.ok) throw new Error(body?.error?.message ?? `Could not load admin profile (${res.status})`);
        if (active) setAdminProfile(body as AdminProfile);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load admin profile.');
      });
    return () => {
      active = false;
    };
  }, [token, signOut]);

  const loadAll = useCallback(
    async (authToken: string, isPoll = false) => {
      if (!isPoll) setError(null);
      const headers = { Authorization: `Bearer ${authToken}` };
      try {
        const [sRes, qRes, rOpenRes, rResolvedRes, hRes] = await Promise.all([
          fetch(`${API}/analytics/summary`, { headers }),
          fetch(`${API}/moderation/queue`, { headers }),
          fetch(`${API}/reports?status=open`, { headers }),
          fetch(`${API}/reports?status=resolved`, { headers }),
          fetch(`${API}/moderation/history`, { headers }),
        ]);
        if ([sRes, qRes, rOpenRes, rResolvedRes, hRes].some((r) => r.status === 401)) {
          signOut();
          setLoginError(
            langRef.current === 'am' ? 'ክፍለ ጊዜው አልቋል። እባክዎ እንደገና ይግቡ።' : 'Session expired. Please sign in again.',
          );
          return;
        }
        if (!sRes.ok || !qRes.ok || !rOpenRes.ok || !rResolvedRes.ok || !hRes.ok) {
          throw new Error(`API error (${sRes.status}/${qRes.status}/${rOpenRes.status})`);
        }
        const [sData, qData, rOpenData, rResolvedData, hData] = await Promise.all([
          sRes.json(),
          qRes.json(),
          rOpenRes.json(),
          rResolvedRes.json(),
          hRes.json(),
        ]);

        const nextQueue: QueueItem[] = Array.isArray(qData) ? qData : [];
        const nextReports: ReportItem[] = Array.isArray(rOpenData) ? rOpenData : [];

        if (seenQueueRef.current && seenReportsRef.current) {
          const newSubs = nextQueue.filter((item) => !seenQueueRef.current!.has(item.id));
          const newReps = nextReports.filter((item) => !seenReportsRef.current!.has(item.id));
          if (newSubs.length > 0 || newReps.length > 0) {
            const parts: string[] = [];
            const amNow = langRef.current === 'am';
            if (newSubs.length > 0) {
              parts.push(
                amNow
                  ? `${newSubs.length} አዲስ ኑዛዜ${newSubs.length > 1 ? 'ዎች' : ''}`
                  : `${newSubs.length} new confession${newSubs.length > 1 ? 's' : ''}`,
              );
            }
            if (newReps.length > 0) {
              parts.push(
                amNow
                  ? `${newReps.length} አዲስ ሪፖርት${newReps.length > 1 ? 'ዎች' : ''}`
                  : `${newReps.length} new report${newReps.length > 1 ? 's' : ''}`,
              );
            }
            const msg = amNow ? `አዲስ ማሳወቂያ፦ ${parts.join('፣ ')}` : `Live alert: ${parts.join(', ')}`;
            showToast(msg);
            if (soundOn) playAlertChime();
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
              new Notification('DBU Secret — Staff Alert', { body: msg, icon: '/favicon-32.png' });
            }
          }
        }
        seenQueueRef.current = new Set(nextQueue.map((i) => i.id));
        seenReportsRef.current = new Set(nextReports.map((i) => i.id));

        setSummary(sData);
        setQueue(nextQueue);
        setOpenReports(nextReports);
        setResolvedReports(Array.isArray(rResolvedData) ? rResolvedData : []);
        setHistory(Array.isArray(hData) ? hData : []);
        setLastSync(new Date());
      } catch (err) {
        if (!isPoll) {
          setError(err instanceof Error ? err.message : 'Failed to load moderation data.');
        }
      }
    },
    [signOut, showToast, soundOn],
  );

  useEffect(() => {
    if (token) void loadAll(token, false);
  }, [token, loadAll]);

  useEffect(() => {
    if (!token || !liveSync) return;
    const timer = window.setInterval(() => void loadAll(token, true), POLL_MS);
    return () => window.clearInterval(timer);
  }, [token, liveSync, loadAll]);

  useEffect(() => {
    if (!token || section !== 'history') return;
    const q = historySearch.trim();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (q) params.set('search', q);
      if (historyStatus !== 'all') params.set('status', historyStatus);
      const qs = params.toString();
      fetch(`${API}/moderation/history${qs ? `?${qs}` : ''}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then(async (res) => {
          if (res.status === 401) {
            signOut();
            return;
          }
          if (!res.ok) return;
          const data = await res.json().catch(() => null);
          if (Array.isArray(data)) setHistory(data);
        })
        .catch(() => undefined);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [token, section, historySearch, historyStatus, signOut]);

  useEffect(() => {
    const id = pendingReviewIdRef.current;
    if (!token || !id || !lastSync) return;

    pendingReviewIdRef.current = null;
    const action = pendingReviewActionRef.current;
    pendingReviewActionRef.current = null;
    const url = new URL(window.location.href);
    url.searchParams.delete('review');
    url.searchParams.delete('reviewAction');
    window.history.replaceState({}, '', url);

    const target = queue.find((item) => item.id === id);
    setSection('queue');
    setQueueFilter('queue');
    if (target) {
      setReviewTarget(target);
      setReviewIntent(action ? { id, action } : null);
    } else {
      showToast(lang === 'am' ? 'ይህ ምስጢር ከአሁን በኋላ በግምገማ ሰልፍ ውስጥ የለም።' : 'This confession is no longer waiting in the review queue.');
    }
  }, [token, lastSync, queue, showToast, lang]);

  useEffect(() => {
    const link = pendingLinkRef.current;
    if (!token || !adminProfile || !link.section) return;

    pendingLinkRef.current = { section: null, usersSearch: null, writer: null };
    window.history.replaceState({}, '', withoutConsoleLink(window.location.href));

    if (!roleCanOpen(adminProfile.role, link.section)) {
      setSection('overview');
      showToast(lang === 'am' ? 'ይህን ገጽ ለመክፈት ፈቃድ የለዎትም።' : 'Your staff role can’t open that page.');
      return;
    }
    setSection(link.section);
    if (link.section === 'queue') setQueueFilter('queue');
    if (link.section === 'reports') setReportsFilter('open');
    if (link.usersSearch) {
      setUsersSearch(link.usersSearch);
      setUsersPage(1);
    }
    setLinkWriter(link.writer);
  }, [token, adminProfile, showToast, lang]);

  useEffect(() => {
    // Reopening Replies later shows everyone again.
    if (section !== 'replies') setLinkWriter(null);
  }, [section]);

  useEffect(() => {
    if (!token || section !== 'broadcast') return;
    let active = true;
    setBroadcastLoading(true);
    fetch(`${API}/moderation/broadcast/audience`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          signOut();
          return;
        }
        if (!res.ok) throw new Error(body?.error?.message ?? `Could not load recipients (${res.status})`);
        if (active) setBroadcastCounts(body as BroadcastCounts);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load broadcast recipients.');
      })
      .finally(() => {
        if (active) setBroadcastLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, section, sectionRefresh, signOut]);

  useEffect(() => {
    if (!token || section !== 'users') return;
    let active = true;
    setUsersLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          search: usersSearch.trim(),
          status: usersStatus,
          kind: usersKind,
          page: String(usersPage),
        });
        const res = await fetch(`${API}/staff/users?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          signOut();
          return;
        }
        if (!res.ok) throw new Error(body?.error?.message ?? `Could not load users (${res.status})`);
        if (active) {
          setManagedUsers(Array.isArray(body?.items) ? body.items : []);
          setManagedUsersTotal(Number(body?.total) || 0);
          const counts = body?.counts;
          setUserCounts(
            counts && Number.isFinite(counts.telegram) && Number.isFinite(counts.web)
              ? { telegram: Number(counts.telegram), web: Number(counts.web) }
              : null,
          );
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Could not load users.');
      } finally {
        if (active) setUsersLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [token, section, sectionRefresh, usersSearch, usersStatus, usersKind, usersPage, signOut]);

  // A revealed Telegram account stays on screen only while its row does.
  useEffect(() => {
    setAccountLookups({});
    setBotMessages({});
  }, [token, section, usersSearch, usersStatus, usersKind, usersPage]);

  useEffect(() => {
    if (!token || section !== 'staff' || adminProfile?.role !== 'super_admin') return;
    let active = true;
    setStaffLoading(true);
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([fetch(`${API}/staff/admins`, { headers }), fetch(`${API}/staff/activity`, { headers })])
      .then(async ([adminsRes, activityRes]) => {
        const [adminsBody, activityBody] = await Promise.all([
          adminsRes.json().catch(() => null),
          activityRes.json().catch(() => null),
        ]);
        if (adminsRes.status === 401 || activityRes.status === 401) {
          if (active) signOut();
          return;
        }
        if (!adminsRes.ok || !activityRes.ok) {
          throw new Error(adminsBody?.error?.message ?? activityBody?.error?.message ?? 'Could not load staff tools.');
        }
        if (active) {
          setStaffAccounts(Array.isArray(adminsBody) ? adminsBody : []);
          setStaffActivity(Array.isArray(activityBody) ? activityBody : []);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load staff.');
      })
      .finally(() => {
        if (active) setStaffLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, section, sectionRefresh, adminProfile?.role, signOut]);

  useEffect(() => {
    if (!token || section !== 'buttons' || (adminProfile?.role !== 'admin' && adminProfile?.role !== 'super_admin')) return;
    let active = true;
    setBotMenuLoading(true);
    fetch(`${API}/staff/bot-menu`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          if (active) signOut();
          return;
        }
        if (!res.ok) throw new Error(body?.error?.message ?? `Could not load bot buttons (${res.status})`);
        const result = validateBotMenuConfig(body);
        if (!result.ok) throw new Error(result.message);
        if (active) {
          setBotMenuConfig(result.config);
          setBotMenuSaved(result.config);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load bot buttons.');
      })
      .finally(() => {
        if (active) setBotMenuLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, section, sectionRefresh, adminProfile?.role, signOut]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (notifOpen && notifBoxRef.current && !notifBoxRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [notifOpen]);

  const notifications: AdminNotification[] = useMemo(() => {
    const readSet = new Set(readIds);
    const list: AdminNotification[] = [
      ...queue.map((q) => ({
        id: `q-${q.id}`,
        kind: 'submission' as const,
        targetId: q.id,
        title: lang === 'am' ? `አዲስ ኑዛዜ · ${q.category?.nameAm ?? 'ሌላ'}` : `Pending confession · ${q.category?.nameEn ?? 'Other'}`,
        body: q.content,
        at: q.createdAt,
        unread: !readSet.has(`q-${q.id}`),
      })),
      ...openReports.map((r) => ({
        id: `r-${r.id}`,
        kind: 'report' as const,
        targetId: r.id,
        title:
          lang === 'am'
            ? `አዲስ ሪፖርት ${padNum(r.confession?.confessionNumber)} · ${reasonLabel(r.reason, true)}`
            : `Report on ${padNum(r.confession?.confessionNumber)} · ${reasonLabel(r.reason, false)}`,
        body: r.details || r.confession?.content || reasonLabel(r.reason, lang === 'am'),
        at: r.createdAt,
        unread: !readSet.has(`r-${r.id}`),
      })),
    ];
    return list.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [queue, openReports, readIds, lang]);

  const unreadCount = useMemo(() => notifications.filter((n) => n.unread).length, [notifications]);

  useEffect(() => {
    const base = 'DBU Secret — Staff Console';
    document.title = token && unreadCount > 0 ? `(${unreadCount}) ${base}` : base;
  }, [token, unreadCount]);

  const markAllRead = () => {
    setReadIds((prev) => Array.from(new Set([...prev, ...notifications.map((n) => n.id)])));
  };

  const openNotification = (n: AdminNotification) => {
    setReadIds((prev) => (prev.includes(n.id) ? prev : [...prev, n.id]));
    setNotifOpen(false);
    if (n.kind === 'submission') {
      setSection('queue');
      setQueueFilter('queue');
      setFocusId(n.targetId);
    } else {
      setSection('reports');
      setReportsFilter('open');
    }
  };

  const enableDesktopAlerts = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setDesktopPerm(perm);
    const amNow = langRef.current === 'am';
    showToast(
      perm === 'granted'
        ? amNow ? 'የዴስክቶፕ ማሳወቂያዎች በርተዋል' : 'Desktop notifications enabled'
        : amNow ? 'የዴስክቶፕ ማሳወቂያዎች ታግደዋል' : 'Desktop notifications blocked',
    );
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.token) {
        throw new Error(body?.error?.message ?? `Sign in failed (${res.status})`);
      }
      sessionStorage.setItem(TOKEN_KEY, body.token);
      setToken(body.token);
      setAdminProfile(body.admin as AdminProfile);
      setPassword('');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoggingIn(false);
    }
  };

  /* Hides a published confession from the app. The API keeps the row and audit-logs who did it. */
  const removeConfession = async (item: HistoryItem) => {
    if (!token || !window.confirm(copy.confirmDeleteConfession(padNum(item.confessionNumber)))) return;
    setError(null);
    setDeletingId(item.id);
    try {
      const res = await fetch(`${API}/staff/confessions/${encodeURIComponent(item.id)}/remove`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      // 409: another admin already removed it, so the card should say so too.
      if (!res.ok && res.status !== 409) throw new Error(body?.error?.message ?? `Delete failed (${res.status})`);
      setHistory((prev) => prev.map((entry) => (entry.id === item.id ? { ...entry, status: 'removed' } : entry)));
      if (res.status === 409) setError(body?.error?.message ?? null);
      else showToast(copy.confessionDeleted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete this confession.');
    } finally {
      setDeletingId(null);
    }
  };

  const changeUserBan = async (user: ManagedUser) => {
    if (!token) return;
    const banned = !user.isBanned;
    const prompt =
      user.telegramId !== null
        ? banned ? copy.confirmBan(user.telegramId) : copy.confirmUnban(user.telegramId)
        : banned ? copy.confirmBanWeb(copy.webRef(user.id)) : copy.confirmUnbanWeb(copy.webRef(user.id));
    if (!window.confirm(prompt)) return;
    setError(null);
    try {
      const res = await fetch(`${API}/staff/users/${encodeURIComponent(user.id)}/ban`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ banned }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `User update failed (${res.status})`);
      setManagedUsers((prev) => prev.map((item) => item.id === user.id ? { ...item, isBanned: banned } : item));
      const amNow = langRef.current === 'am';
      showToast(banned ? (amNow ? 'ተጠቃሚው ታግዷል' : 'User banned') : amNow ? 'እገዳው ተነስቷል' : 'Ban lifted');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update user.');
    }
  };

  /* Asks the API (and through it Telegram) who is behind an account. The API audit-logs every call. */
  const lookUpTelegramAccount = async (user: Pick<ManagedUser, 'id' | 'kind'>) => {
    if (!token || user.kind !== 'telegram') return;
    setAccountLookups((prev) => ({ ...prev, [user.id]: { status: 'loading' } }));
    let next: AccountLookup;
    try {
      const res = await fetch(`${API}/staff/users/${encodeURIComponent(user.id)}/telegram`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok || !body || typeof body.reachable !== 'boolean') {
        throw new Error(body?.error?.message ?? `Lookup failed (${res.status})`);
      }
      next = { status: 'done', account: body as TelegramAccount };
    } catch (err) {
      next = { status: 'error', message: err instanceof Error ? err.message : 'Lookup failed.' };
    }
    // If the admin hid the panel or the list changed meanwhile, the answer is dropped.
    setAccountLookups((prev) => (user.id in prev ? { ...prev, [user.id]: next } : prev));
    if (next.status === 'done' && next.account.reachable) {
      const { username, firstName, lastName } = next.account;
      const name = [firstName, lastName].filter(Boolean).join(' ') || null;
      setManagedUsers((prev) => prev.map((item) => (item.id === user.id ? { ...item, username, name } : item)));
      // The same person may be waiting in the review queue; show what Telegram just told us there too.
      const fill = (item: QueueItem): QueueItem =>
        item.author?.identity?.userId === user.id
          ? { ...item, author: { ...item.author, identity: { ...item.author.identity, username, name } } }
          : item;
      setQueue((prev) => prev.map(fill));
      setReviewTarget((current) => (current ? fill(current) : current));
    }
  };

  const openBotMessage = (id: string) =>
    setBotMessages((prev) => (id in prev ? prev : { ...prev, [id]: { text: '', status: 'editing' } }));
  const closeBotMessage = (id: string) =>
    setBotMessages((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  const editBotMessage = (id: string, text: string) =>
    setBotMessages((prev) => (id in prev ? { ...prev, [id]: { text, status: 'editing' } } : prev));

  /* Sends one person a message from the team through the bot. The API audit-logs each delivered message. */
  const sendBotMessage = async (userId: string) => {
    const draft = botMessages[userId];
    if (!token || !draft || !draft.text.trim() || draft.status === 'sending') return;
    setBotMessages((prev) => ({ ...prev, [userId]: { ...draft, status: 'sending', note: undefined } }));
    let note: string;
    try {
      const res = await fetch(`${API}/staff/users/${encodeURIComponent(userId)}/message`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: draft.text }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok || !body || typeof body.delivered !== 'boolean') {
        throw new Error(body?.error?.message ?? `Message failed (${res.status})`);
      }
      if (body.delivered) {
        closeBotMessage(userId);
        showToast(copy.messageDelivered);
        return;
      }
      const reason = body.reason as keyof typeof copy.notDelivered;
      note = copy.notDelivered[reason] ?? copy.notDelivered.unavailable;
    } catch (err) {
      note = err instanceof Error ? err.message : 'Message failed.';
    }
    setBotMessages((prev) => {
      const current = prev[userId];
      return current ? { ...prev, [userId]: { ...current, status: 'failed', note } } : prev;
    });
  };

  /* The message box shared by the Users list and the review dialog. */
  const botComposer = (userId: string, who: string, composerId: string) => {
    const draft = botMessages[userId];
    if (!draft) return null;
    return (
      <form
        id={composerId}
        className="bot-composer"
        data-status={draft.status}
        onSubmit={(e) => {
          e.preventDefault();
          void sendBotMessage(userId);
        }}
      >
        <label className="bot-composer-label" htmlFor={`${composerId}-text`}>
          {copy.botComposerLabel(who)}
        </label>
        <textarea
          id={`${composerId}-text`}
          className="field-input bot-composer-text"
          rows={3}
          maxLength={1000}
          value={draft.text}
          placeholder={copy.botComposerPlaceholder}
          disabled={draft.status === 'sending'}
          autoFocus
          onChange={(e) => editBotMessage(userId, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void sendBotMessage(userId);
            }
            if (e.key === 'Escape') {
              e.stopPropagation();
              closeBotMessage(userId);
            }
          }}
        />
        <p className="bot-composer-hint">{copy.botComposerHint}</p>
        {draft.status === 'failed' && draft.note && (
          <p className="bot-composer-note" role="alert">{draft.note}</p>
        )}
        <div className="bot-composer-foot">
          <span className="bot-composer-count" aria-live="polite">{draft.text.length}/1000</span>
          <button type="button" className="pill-btn" onClick={() => closeBotMessage(userId)}>
            {copy.cancel}
          </button>
          <button
            type="submit"
            className="admin-cta bot-composer-send"
            disabled={!draft.text.trim() || draft.status === 'sending'}
          >
            {draft.status === 'sending' ? copy.sending : copy.send}
          </button>
        </div>
      </form>
    );
  };

  /* Who sent a post, with ways to reach them. Admins only: the API sends `identity` to no one else. */
  const senderTools = (identity: NonNullable<AuthorSummary['identity']>, scope: 'card' | 'review'): ReactNode => {
    const title = identity.name ?? (identity.username ? `@${identity.username}` : copy.unknownName);
    const chatLink = identity.username
      ? `https://t.me/${encodeURIComponent(identity.username)}`
      : `tg://user?id=${encodeURIComponent(identity.telegramId)}`;
    const composerId = `${scope}-message-${identity.userId}`;
    const open = Boolean(botMessages[identity.userId]);
    const lookup = accountLookups[identity.userId];
    const panelId = `${scope}-tg-account-${identity.userId}`;
    return (
      <div className="post-facts-identity">
        <div className="managed-user-title">
          <strong data-unknown={!identity.name && !identity.username}>{title}</strong>
          {identity.username ? (
            <a className="user-handle" href={chatLink} target="_blank" rel="noopener noreferrer">@{identity.username}</a>
          ) : (
            <span className="user-handle" data-none="true">{copy.noUsername}</span>
          )}
          <span className="user-tgid">ID {identity.telegramId}</span>
          <span className="user-reactions">{copy.reactionsReceived}: {identity.reactions.toLocaleString()}</span>
        </div>
        <div className="managed-user-actions">
          <a
            className="pill-btn user-action-btn"
            data-tone="tg"
            href={chatLink}
            target={identity.username ? '_blank' : undefined}
            rel="noopener noreferrer"
            title={identity.username ? copy.messageLinkHint : copy.messageLinkHintNoUsername}
          >
            <ChatIcon />
            <span>{copy.messageLink}</span>
            <span aria-hidden="true">↗</span>
          </a>
          <button
            type="button"
            className="pill-btn user-action-btn"
            aria-expanded={open}
            aria-controls={open ? composerId : undefined}
            onClick={() => (open ? closeBotMessage(identity.userId) : openBotMessage(identity.userId))}
          >
            <BotIcon />
            <span>{copy.sendViaBot}</span>
          </button>
          <button
            type="button"
            className="pill-btn user-action-btn user-lookup-btn"
            aria-expanded={Boolean(lookup)}
            aria-controls={lookup ? panelId : undefined}
            disabled={lookup?.status === 'loading'}
            onClick={() => (lookup ? hideTelegramAccount(identity.userId) : void lookUpTelegramAccount({ id: identity.userId, kind: 'telegram' }))}
          >
            <ProfileIcon />
            <span>{lookup ? copy.hideAccount : copy.showAccount}</span>
          </button>
        </div>
        {botComposer(identity.userId, title, composerId)}
        {lookup && (
          <TelegramAccountPanel
            id={panelId}
            lookup={lookup}
            am={am}
            onRetry={() => void lookUpTelegramAccount({ id: identity.userId, kind: 'telegram' })}
          />
        )}
      </div>
    );
  };

  const hideTelegramAccount = (id: string) => {
    setAccountLookups((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  /* Bans whoever sent a confession; the API never says who that is. */
  const changeSenderBan = async (item: QueueItem) => {
    if (!token || !item.author || senderBanBusy) return;
    const banned = !item.author.banned;
    if (!window.confirm(banned ? copy.confirmBanSender : copy.confirmUnbanSender)) return;
    setSenderBanBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/staff/confessions/${encodeURIComponent(item.id)}/sender-ban`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ banned }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Sender update failed (${res.status})`);
      const mark = (entry: QueueItem): QueueItem =>
        entry.id === item.id && entry.author ? { ...entry, author: { ...entry.author, banned } } : entry;
      setQueue((prev) => prev.map(mark));
      setReviewTarget((current) => (current ? mark(current) : current));
      // The sender's other waiting posts show the ban once the queue reloads.
      void loadAll(token);
      const amNow = langRef.current === 'am';
      showToast(banned ? (amNow ? 'ላኪው ታግዷል' : 'Sender banned') : amNow ? 'የላኪው እገዳ ተነስቷል' : 'Sender’s ban lifted');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the sender.');
    } finally {
      setSenderBanBusy(false);
    }
  };

  const generateStaffPassword = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
    const bytes = new Uint32Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (n) => alphabet[n % alphabet.length]).join('');
  };

  const copyStaffCredentials = async (creds: { username: string; password: string; role: string }) => {
    const loginUrl = `${window.location.origin}${window.location.pathname}`;
    const text = `DBU Secret Staff Console\nURL: ${loginUrl}\nUsername: ${creds.username}\nPassword: ${creds.password}\nRole: ${creds.role}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast(copy.credentialsCopied);
    } catch {
      showToast(creds.password);
    }
  };

  const createStaffAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || staffSaving) return;
    setStaffSaving(true);
    setError(null);
    const createdUsername = staffUsername.trim();
    const createdPassword = staffPassword;
    try {
      const res = await fetch(`${API}/staff/admins`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ username: createdUsername, password: createdPassword, role: staffRole }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not create account (${res.status})`);
      setStaffAccounts((prev) => [...prev, body]);
      setStaffActivity((prev) => [{
        id: `local-${Date.now()}`,
        action: 'create_admin',
        entity: 'admin',
        entityId: body.id,
        createdAt: new Date().toISOString(),
        admin: { username: adminProfile?.username ?? 'admin' },
      }, ...prev]);
      setStaffCredentials({ username: body.username, password: createdPassword, role: body.role });
      setStaffUsername('');
      setStaffPassword('');
      setStaffPasswordVisible(false);
      showToast(langRef.current === 'am' ? 'የሰራተኛ አካውንት ተፈጥሯል' : 'Staff account created');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create staff account.');
    } finally {
      setStaffSaving(false);
    }
  };

  const updateStaffAccount = async (
    staff: StaffAccount,
    changes: { isActive?: boolean; role?: 'moderator' | 'admin'; password?: string },
  ) => {
    if (!token || staffBusyId) return;
    const confirmed = changes.isActive === false
      ? window.confirm(copy.confirmDeactivate(staff.username))
      : changes.role
        ? window.confirm(copy.confirmRoleChange(staff.username, changes.role))
        : true;
    if (!confirmed) return;
    setStaffBusyId(staff.id);
    setError(null);
    try {
      const res = await fetch(`${API}/staff/admins/${encodeURIComponent(staff.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(changes),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not update account (${res.status})`);
      setStaffAccounts((prev) => prev.map((item) => item.id === staff.id ? body : item));
      setStaffActivity((prev) => [{
        id: `local-${Date.now()}`,
        action: changes.password
          ? 'reset_admin_password'
          : changes.isActive !== undefined
            ? (changes.isActive ? 'activate_admin' : 'deactivate_admin')
            : 'change_admin_role',
        entity: 'admin',
        entityId: staff.id,
        createdAt: new Date().toISOString(),
        admin: { username: adminProfile?.username ?? 'admin' },
      }, ...prev]);
      if (changes.password) {
        setStaffCredentials({ username: staff.username, password: changes.password, role: body.role });
        setResetTargetId(null);
        setResetPasswordValue('');
        setResetPasswordVisible(false);
        showToast(copy.passwordResetDone);
      } else {
        showToast(langRef.current === 'am' ? 'የሰራተኛ አካውንት ተዘምኗል' : 'Staff account updated');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update staff account.');
    } finally {
      setStaffBusyId(null);
    }
  };

  const broadcastDrafts = useBroadcastDrafts({
    token,
    lang,
    enabled: section === 'broadcast' && (adminProfile?.role === 'admin' || adminProfile?.role === 'super_admin'),
    onUnauthorized: signOut,
    onError: setError,
  });
  const outreach = outreachCopy(lang);
  const broadcastText = { title: broadcastTitle.trim(), message: broadcastMessage.trim(), audience: broadcastAudience };
  const broadcastHasText = Boolean(broadcastText.title || broadcastText.message);
  const broadcastDirty = openDraft
    ? openDraft.title !== broadcastText.title ||
      openDraft.message !== broadcastText.message ||
      openDraft.audience !== broadcastText.audience
    : broadcastHasText;
  const broadcastBlanks = findBlanks(`${broadcastTitle}\n${broadcastMessage}`);

  const setBroadcastForm = (title: string, message: string, audience: BroadcastAudience = broadcastAudience) => {
    setBroadcastTitle(title.slice(0, 100));
    setBroadcastMessage(message.slice(0, 3900));
    setBroadcastAudience(audience);
    setBroadcastConfirmed(false);
    setBroadcastResult(null);
  };

  /* A template starts a new message, written for the audience picked right now. */
  const pickTemplate = (template: BroadcastTemplate) => {
    if (broadcastHasText && !window.confirm(outreach.confirmReplace)) return;
    const filled = fillTemplate(template, broadcastAudience);
    setOpenDraft(null);
    setBroadcastForm(filled.title, filled.message);
  };

  const openSavedDraft = (draft: BroadcastDraft) => {
    if (broadcastDirty && broadcastHasText && !window.confirm(outreach.confirmOpenDraft)) return;
    setOpenDraft(draft);
    setBroadcastForm(draft.title, draft.message, draft.audience);
  };

  const startNewBroadcast = () => {
    if (broadcastDirty && broadcastHasText && !window.confirm(outreach.confirmNewMessage)) return;
    setOpenDraft(null);
    setBroadcastForm('', '');
  };

  const saveBroadcastDraft = async (asNew: boolean) => {
    const saved = await broadcastDrafts.save(broadcastText, asNew ? null : openDraft?.id ?? null);
    if (!saved) return;
    setOpenDraft(saved);
    showToast(outreach.draftSaved);
  };

  /* Deleting the open draft keeps its text in the form, as a new unsaved message. */
  const deleteBroadcastDraft = async (draft: BroadcastDraft) => {
    if (!window.confirm(outreach.confirmDeleteDraft(draft.title || outreach.untitled))) return;
    if (!(await broadcastDrafts.remove(draft.id))) return;
    if (openDraft?.id === draft.id) setOpenDraft(null);
    showToast(outreach.draftDeleted);
  };

  useEffect(() => {
    if (!token || (section !== 'queue' && section !== 'autopost')) return;
    let active = true;
    fetch(`${API}/staff/publishing`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          if (active) signOut();
          return;
        }
        if (!res.ok || typeof body?.autoPublish !== 'boolean') {
          throw new Error(body?.error?.message ?? `Could not load the Auto-post setting (${res.status})`);
        }
        if (active) {
          setAutoPublish(body.autoPublish);
          setAutoPublishError(null);
        }
      })
      .catch((err) => {
        if (active) setAutoPublishError(err instanceof Error ? err.message : 'Could not load the Auto-post setting.');
      });
    return () => {
      active = false;
    };
  }, [token, section, sectionRefresh, signOut]);

  useEffect(() => {
    const canManage = adminProfile?.role === 'admin' || adminProfile?.role === 'super_admin';
    if (!token || section !== 'overview' || !canManage) return;
    let active = true;
    fetch(`${API}/staff/community-stats`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          if (active) signOut();
          return;
        }
        if (!res.ok || typeof body?.enabled !== 'boolean' || typeof body?.count !== 'number' || typeof body?.realCount !== 'number') {
          throw new Error(body?.error?.message ?? `Could not load member count (${res.status})`);
        }
        if (active) {
          setCommunityStats({ enabled: body.enabled, count: body.count, hourlyIncrease: typeof body.hourlyIncrease === 'number' ? body.hourlyIncrease : 0, realCount: body.realCount });
          setCommunityCountDraft(String(body.count));
          setHourlyIncreaseDraft(typeof body.hourlyIncrease === 'number' ? body.hourlyIncrease : 0);
          setCommunityStatsError(null);
        }
      })
      .catch((err) => {
        if (active) setCommunityStatsError(err instanceof Error ? err.message : 'Could not load member count.');
      });
    return () => {
      active = false;
    };
  }, [token, section, sectionRefresh, signOut, adminProfile?.role]);

  useEffect(() => {
    const canManage = adminProfile?.role === 'admin' || adminProfile?.role === 'super_admin';
    if (!token || section !== 'overview' || !canManage) return;
    let active = true;
    fetch(`${API}/staff/home-hero`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error?.message ?? `Could not load home section (${res.status})`);
        if (active) setHomeHero(body as HomeHeroConfig);
      })
      .catch((error) => {
        if (active) setHomeHeroError(error instanceof Error ? error.message : 'Could not load home section.');
      });
    return () => { active = false; };
  }, [token, section, sectionRefresh, adminProfile?.role]);

  const saveHomeHero = async () => {
    if (!token || !homeHero || homeHeroSaving) return;
    setHomeHeroSaving(true);
    setHomeHeroError(null);
    try {
      const res = await fetch(`${API}/staff/home-hero`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ config: homeHero }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? 'Could not save home section.');
      showToast(am ? 'የመነሻ ክፍል ተቀምጧል' : 'Home section saved.');
      setSectionRefresh((value) => value + 1);
    } catch (error) {
      setHomeHeroError(error instanceof Error ? error.message : 'Could not save home section.');
    } finally {
      setHomeHeroSaving(false);
    }
  };

  const saveCommunityStats = async (enabled: boolean) => {
    if (!token || communityStatsSaving) return;
    const count = Number(communityCountDraft);
    if (!Number.isSafeInteger(count) || count < 0 || count > 999_999_999) {
      setCommunityStatsError(lang === 'am' ? '0 እስከ 999999999 ቁጥር ያስገቡ።' : 'Enter a whole number from 0 to 999999999.');
      return;
    }
    setCommunityStatsSaving(true);
    setCommunityStatsError(null);
    try {
      const res = await fetch(`${API}/staff/community-stats`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ enabled, count, hourlyIncrease: hourlyIncreaseDraft }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok || typeof body?.enabled !== 'boolean' || typeof body?.count !== 'number' || typeof body?.realCount !== 'number') {
        throw new Error(body?.error?.message ?? `Could not save member count (${res.status})`);
      }
      setCommunityStats({ enabled: body.enabled, count: body.count, hourlyIncrease: typeof body.hourlyIncrease === 'number' ? body.hourlyIncrease : hourlyIncreaseDraft, realCount: body.realCount });
      setCommunityCountDraft(String(body.count));
      setHourlyIncreaseDraft(typeof body.hourlyIncrease === 'number' ? body.hourlyIncrease : hourlyIncreaseDraft);
      showToast(lang === 'am' ? 'የአባላት ቁጥር ተቀምጧል።' : 'Member count saved.');
    } catch (err) {
      setCommunityStatsError(err instanceof Error ? err.message : 'Could not save member count.');
    } finally {
      setCommunityStatsSaving(false);
    }
  };

  /* The switch shows the server's answer: if saving fails, it keeps the previous state and the page says why. */
  const changeAutoPublish = async (next: boolean) => {
    if (!token || autoPublishSaving) return;
    const t = AUTO_POST_COPY[langRef.current];
    // Turning it on lets Telegram posts skip review, so an accidental tap must not do that.
    if (next && !window.confirm(t.confirmOn)) return;
    setAutoPublishSaving(true);
    setAutoPublishError(null);
    try {
      const res = await fetch(`${API}/staff/publishing`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ autoPublish: next }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok || typeof body?.autoPublish !== 'boolean') {
        throw new Error(body?.error?.message ?? `Could not save Auto-post (${res.status})`);
      }
      setAutoPublish(body.autoPublish);
      showToast(body.autoPublish ? t.savedOn : t.savedOff);
    } catch (err) {
      setAutoPublishError(err instanceof Error ? err.message : 'Could not save Auto-post.');
    } finally {
      setAutoPublishSaving(false);
    }
  };

  const saveReactionBoost = async (confessionId: string) => {
    if (!token || reactionBoostSaving) return;
    const count = Number(reactionBoostCount[confessionId] ?? 0);
    if (!Number.isSafeInteger(count) || count < 0 || count > 999999) {
      showToast(am ? '0 እስከ 999999 ቁጥር ያስገቡ' : 'Enter a whole number from 0 to 999999.');
      return;
    }
    setReactionBoostSaving(confessionId);
    try {
      const res = await fetch(`${API}/staff/confessions/${encodeURIComponent(confessionId)}/reaction-boost`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ kind: reactionBoostKind, count }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? 'Could not save reaction count.');
      showToast(am ? 'የምላሽ ቁጥር ተቀምጧል' : 'Reaction count saved.');
      setSectionRefresh((value) => value + 1);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not save reaction count.');
    } finally {
      setReactionBoostSaving(null);
    }
  };

  const updateBotMenuButton = (id: BotMenuButtonId, changes: Partial<BotMenuButton>) => {
    setBotMenuConfig((current) => ({
      buttons: current.buttons.map((button) => button.id === id ? { ...button, ...changes } : button),
    }));
  };

  const saveBotMenu = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || botMenuSaving) return;
    const result = validateBotMenuConfig(botMenuConfig);
    if (!result.ok) {
      setError(result.message);
      return;
    }

    setBotMenuSaving(true);
    setError(null);
    try {
      const res = await fetch(`${API}/staff/bot-menu`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(result.config),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 401) {
        signOut();
        return;
      }
      if (!res.ok) throw new Error(body?.error?.message ?? `Could not save bot buttons (${res.status})`);
      const saved = validateBotMenuConfig(body?.config);
      if (!saved.ok) throw new Error(saved.message);
      setBotMenuConfig(saved.config);
      setBotMenuSaved(saved.config);
      showToast(langRef.current === 'am' ? 'የቦት ቁልፎች ተቀምጠዋል' : 'Bot buttons saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save bot buttons.');
    } finally {
      setBotMenuSaving(false);
    }
  };

  const sendBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !broadcastConfirmed || broadcastSending) return;
    const controller = new AbortController();
    broadcastAbortRef.current = controller;
    setBroadcastSending(true);
    setBroadcastResult(null);
    setError(null);
    let cursor: string | null = null;
    let done = false;
    const progress: BroadcastProgress = {
      targeted: broadcastCounts?.[broadcastAudience] ?? 0,
      processed: 0,
      sent: 0,
      failed: 0,
    };
    setBroadcastProgress(progress);
    try {
      while (!done) {
        const res: Response = await fetch(`${API}/moderation/broadcast`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            title: broadcastTitle.trim(),
            message: broadcastMessage.trim(),
            audience: broadcastAudience,
            cursor,
          }),
          signal: controller.signal,
        });
        const body: BroadcastBatchResponse | null = await res.json().catch(() => null);
        if (res.status === 401) {
          signOut();
          return;
        }
        if (controller.signal.aborted) return;
        if (!res.ok || !body) throw new Error(body?.error?.message ?? `Broadcast failed (${res.status})`);
        progress.targeted = body.targeted;
        progress.processed += body.processed;
        progress.sent += body.sent;
        progress.failed += body.failed;
        cursor = body.nextCursor;
        done = body.done;
        setBroadcastProgress({ ...progress });
      }
      setBroadcastResult({ targeted: progress.targeted, sent: progress.sent, failed: progress.failed });
      setBroadcastConfirmed(false);
      showToast(
        langRef.current === 'am'
          ? `መልእክቱ ከ${progress.targeted} ተጠቃሚዎች ለ${progress.sent} ደርሷል`
          : `Message sent to ${progress.sent} of ${progress.targeted} users`,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Broadcast failed.');
      }
    } finally {
      if (broadcastAbortRef.current === controller) broadcastAbortRef.current = null;
      setBroadcastSending(false);
    }
  };

  const decideMany = useCallback(
    async (items: QueueItem[], action: 'publish' | 'reject' | 'revise', reason?: string, note?: string) => {
      if (!token || items.length === 0 || busyId) return;
      setBusyId(items[0]!.id);
      setError(null);
      try {
        const results = await Promise.all(
          items.map(async (item) => {
            const res = await fetch(`${API}/moderation/${encodeURIComponent(item.id)}/decision`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
              body: JSON.stringify({ action, reason, note }),
            });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(body?.error?.message ?? `Failed (${res.status})`);
            return body;
          }),
        );
        setSelectedIds((prev) => prev.filter((id) => !items.some((i) => i.id === id)));
        setRejectTarget(null);
        setRejectNote('');
        if (items.length === 1 && action === 'publish') {
          showToast(
            langRef.current === 'am'
              ? `${padNum(results[0]?.number)} ሆኖ ታትሟል`
              : `Published as ${padNum(results[0]?.number)}`,
          );
        } else if (action === 'publish') {
          showToast(langRef.current === 'am' ? `${items.length} ኑዛዜዎች ታትመዋል` : `${items.length} confessions published`);
        } else if (action === 'revise') {
          showToast(langRef.current === 'am' ? 'ለማስተካከያ ተመልሷል' : 'Returned for revision');
        } else {
          const amNow = langRef.current === 'am';
          showToast(
            items.length === 1
              ? amNow ? 'ኑዛዜው ውድቅ ተደርጓል' : 'Confession rejected'
              : amNow ? `${items.length} ኑዛዜዎች ውድቅ ተደርገዋል` : `${items.length} confessions rejected`,
          );
        }
        await loadAll(token, false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Moderation action failed.');
      } finally {
        setBusyId(null);
      }
    },
    [token, busyId, loadAll, showToast],
  );

  const resolveReport = async (reportId: string, action: 'dismiss' | 'remove') => {
    if (!token || busyId) return;
    setBusyId(reportId);
    setError(null);
    try {
      const res = await fetch(`${API}/moderation/reports/${encodeURIComponent(reportId)}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `Resolve failed (${res.status})`);
      const amNow = langRef.current === 'am';
      showToast(
        action === 'remove'
          ? amNow ? 'ልጥፉ ተወግዶ ሪፖርቱ ተፈቷል' : 'Post removed and report resolved'
          : amNow ? 'ሪፖርቱ ተዘግቷል' : 'Report dismissed',
      );
      await loadAll(token, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve report.');
    } finally {
      setBusyId(null);
    }
  };

  const reportedQueue = useMemo(() => queue.filter((q) => (q.openReports ?? 0) > 0), [queue]);
  const scopedQueue = queueFilter === 'reported' ? reportedQueue : queue;

  const categories = useMemo(() => {
    const map = new Map<string, CategoryRef>();
    for (const q of queue) {
      if (q.category) map.set(q.category.slug, q.category);
    }
    return [...map.values()];
  }, [queue]);

  const visibleQueue = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return scopedQueue
      .filter((item) => catFilter === 'all' || item.category?.slug === catFilter)
      .filter((item) => {
        if (!needle) return true;
        const identity = item.author?.identity;
        return (
          item.content.toLowerCase().includes(needle) ||
          (item.confessionNumber ? `${padNum(item.confessionNumber)} ${item.confessionNumber}`.toLowerCase().includes(needle) : false) ||
          (needle.length >= 4 && item.id.toLowerCase().startsWith(needle)) ||
          (item.category?.nameEn ?? '').toLowerCase().includes(needle) ||
          (item.category?.nameAm ?? '').includes(needle) ||
          personaFor(item.id).name.toLowerCase().includes(needle) ||
          (identity?.username ?? '').toLowerCase().includes(needle) ||
          (identity?.name ?? '').toLowerCase().includes(needle) ||
          (identity?.telegramId ?? '').includes(needle)
        );
      })
      .sort((a, b) =>
        sortBy === 'reported'
          ? (b.openReports ?? 0) - (a.openReports ?? 0) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          : new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
  }, [scopedQueue, catFilter, search, sortBy]);

  useEffect(() => {
    if (!token || section !== 'queue' || rejectTarget) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      // A focused video uses the arrow keys for volume and seeking.
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.tagName === 'VIDEO')) return;
      if (e.metaKey || e.ctrlKey || e.altKey || visibleQueue.length === 0) return;
      const idx = visibleQueue.findIndex((item) => item.id === focusId);
      const at = idx >= 0 ? idx : 0;
      const key = e.key.toLowerCase();
      if (key === 'j' || key === 'arrowdown') {
        e.preventDefault();
        setFocusId(visibleQueue[Math.min(at + 1, visibleQueue.length - 1)]!.id);
      } else if (key === 'k' || key === 'arrowup') {
        e.preventDefault();
        setFocusId(visibleQueue[Math.max(at - 1, 0)]!.id);
      } else if (key === 'a') {
        e.preventDefault();
        void decideMany([visibleQueue[at]!], 'publish');
      } else if (key === 'r') {
        e.preventDefault();
        setRejectTarget([visibleQueue[at]!]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [token, section, rejectTarget, visibleQueue, focusId, decideMany]);

  useEffect(() => {
    if (!reviewTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setReviewTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reviewTarget]);

  const weekData: ActivityDay[] = useMemo(() => {
    if (summary?.activity7d && summary.activity7d.length === 7) return summary.activity7d;
    return [
      { day: 'Mon', dayAm: 'ሰኞ', value: 0, approved: 0, rejected: 0 },
      { day: 'Tue', dayAm: 'ማክ', value: 0, approved: 0, rejected: 0 },
      { day: 'Wed', dayAm: 'ረቡ', value: 0, approved: 0, rejected: 0 },
      { day: 'Thu', dayAm: 'ሐሙ', value: 0, approved: 0, rejected: 0 },
      { day: 'Fri', dayAm: 'ዓር', value: 0, approved: 0, rejected: 0 },
      { day: 'Sat', dayAm: 'ቅዳ', value: 0, approved: 0, rejected: 0 },
      { day: 'Sun', dayAm: 'እሑ', value: 0, approved: 0, rejected: 0 },
    ];
  }, [summary]);

  const weekMax = Math.max(1, ...weekData.map((d) => d.value));
  const weekTotal = weekData.reduce((acc, d) => acc + d.value, 0);
  const activeDay = weekData[selectedDay] ?? weekData[weekData.length - 1]!;
  const topicMix = summary?.topicMix ?? [];
  const topicMax = Math.max(1, ...topicMix.map((t) => t.count));

  const decidedTotal = (summary?.published ?? 0) + (summary?.rejected ?? 0);
  const approvalRate = decidedTotal > 0 ? Math.round(((summary?.published ?? 0) / decidedTotal) * 100) : 100;
  const oldest = queue[0];
  const oldestWaitLabel = oldest ? relTime(oldest.createdAt, lang === 'am') : '—';
  const oldestStale = oldest ? Date.now() - new Date(oldest.createdAt).getTime() > 60 * 60 * 1000 : false;

  const am = lang === 'am';
  const copy = am
    ? {
        title: 'የአስተዳደር ገጽ',
        sub: 'DBU Secret · የግምገማ እና የማሳወቂያ ማዕከል',
        signInTitle: 'የአስተዳደር መግቢያ',
        signInSub: 'ኑዛዜዎችን ለመገምገም እና ማሳወቂያዎችን ለመከታተል ይግቡ።',
        username: 'የተጠቃሚ ስም',
        password: 'የይለፍ ቃል',
        signIn: 'ግባ',
        signingIn: 'በመግባት ላይ…',
        sections: { overview: 'አጠቃላይ', queue: 'ሰልፍ', reports: 'ሪፖርቶች', history: 'ታሪክ', replies: 'ምላሾች', users: 'ተጠቃሚዎች', 'bot-admins': 'የቦት አስተዳዳሪዎች', staff: 'አስተዳዳሪዎች', broadcast: 'መልእክት ላክ', buttons: 'የቦት ቁልፎች', autopost: 'ራስ-ሰር ማተም', cleanup: 'በብዛት ማስወገድ' },
        sectionSubs: {
          overview: 'አሁን የእርስዎን ትኩረት የሚሹ ጉዳዮች',
          queue: 'ከመታተማቸው በፊት ኑዛዜዎችን ይገምግሙ',
          reports: 'ተማሪዎች ምልክት ያደረጉባቸው ልጥፎችና ምላሾች',
          history: 'ውሳኔ የተሰጠባቸው ሁሉ',
          replies: 'ሰዎች የጻፏቸው ምላሾችና ማን እንደጻፋቸው',
          users: 'ከእያንዳንዱ መለያ ጀርባ ያለው ማን እንደሆነና መዳረሻ',
          'bot-admins': 'በቴሌግራም ቦት ላይ ብዙ አስተዳዳሪዎችንና ገምጋሚዎችን ያክሉ',
          staff: 'አወያዮች፣ አስተዳዳሪዎች እና መዳረሻቸው',
          broadcast: 'በቦቱ በኩል ለተማሪዎች መልእክት ይላኩ',
          buttons: 'የቦቱን ምናሌ ቁልፎች ያስተካክሉ',
          autopost: 'ኑዛዜዎች ከመታየታቸው በፊት ማጽደቅ ያስፈልጋቸው እንደሆነ ይምረጡ',
          cleanup: 'በቀን፣ ወር፣ ርዕስ ወይም ሁኔታ ኑዛዜዎችን ያስወግዱ',
        },
        navGroups: { moderation: 'ቁጥጥር', people: 'ሰዎች', outreach: 'ግንኙነት' },
        consoleName: 'የአስተዳዳሪ ማዕከል',
        more: 'ተጨማሪ',
        themeLabel: 'ገጽታ',
        themeLight: 'ብሩህ',
        themeDark: 'ጨለማ',
        pending: 'በመጠበቅ ላይ',
        published: 'የታተሙ',
        reports: 'ሪፖርቶች',
        last24h: 'ባለፉት 24 ሰዓት',
        approvalRate: 'የተፈቀደ መጠን',
        oldestWaiting: 'ረጅም ቆይታ',
        slaTarget: 'የምላሽ ግብ',
        weekTitle: 'የዚህ ሳምንት ኑዛዜዎች',
        weekSub: 'ዝርዝር ለማየት ቀን ይንኩ',
        topicTitle: 'የርዕስ ስርጭት',
        topicSub: 'የሁሉም ኑዛዜዎች የርዕስ ድርሻ',
        attention: 'ትኩረት የሚፈልጉ',
        attentionEmpty: 'በመጠበቅ ላይ ያለ ኑዛዜ ወይም ክፍት ሪፖርት የለም',
        openQueue: 'ሰልፉን ክፈት',
        openReports: 'ሪፖርቶችን ክፈት',
        slaLine: (v: string) => `ረጅም ቆይታ ${v} · ግብ፦ ከ1 ሰዓት በታች`,
        changeAutoPost: 'ቀይር',
        search: 'ጽሑፍ፣ ርዕስ ወይም ስም ፈልግ',
        allTopics: 'ሁሉም ርዕሶች',
        oldest: 'የቆዩ',
        reported: 'ሪፖርት ያላቸው',
        selectAll: 'ሁሉንም ምረጥ',
        approve: 'አጽድቅና አትም',
        reject: 'ውድቅ',
        revise: 'ማስተካከያ ጠይቅ',
        dismiss: 'ዝጋ',
        remove: 'ልጥፉን አስወግድ',
        reasonTitle: 'የውድቅ ምክንያት',
        noteLabel: 'የገምጋሚ ማስታወሻ (አማራጭ)',
        notePlaceholder: 'ለጸሐፊው ማስታወሻ ወይም ምክንያት…',
        cancel: 'ሰርዝ',
        notifications: 'ማሳወቂያዎች',
        markRead: 'ሁሉንም አንብብ',
        noNotifs: 'ሁሉም ታይቷል።',
        refresh: 'አድስ',
        signOut: 'ውጣ',
        live: 'ቀጥታ',
        paused: 'ቆሟል',
        usersTitle: 'የተጠቃሚ አስተዳደር',
        usersDescription: 'ከእያንዳንዱ የቴሌግራም መለያ ጀርባ ያለውን ሰው ይመልከቱ፣ መልእክት ይላኩ፣ መዳረሻን ይቆጣጠሩ።',
        accountKind: 'የመለያ ዓይነት',
        kindAll: 'ሁሉም',
        kindTelegram: 'የቴሌግራም መለያዎች',
        kindWeb: 'የድር ጎብኚዎች',
        kindAllNote: 'የቴሌግራም መለያዎች በቴሌግራም የተረጋገጡ ናቸው። የድር ጎብኚዎች መተግበሪያውን በተራ አሳሽ የከፈቱ ናቸው፤ ማንነታቸውን የሚያረጋግጥ የለም።',
        kindTelegramNote: 'በቴሌግራም የተረጋገጡ። «የቴሌግራም መለያ አሳይ» ከመለያው ጀርባ ያለውን ሰው ቴሌግራምን ይጠይቃል፤ እያንዳንዱ ፍለጋ በኦዲት መዝገብ ይመዘገባል።',
        kindWebNote: 'ከቴሌግራም ውጭ የተከፈቱ ስለሆኑ ማንነታቸውን የሚያረጋግጥ የለም። እገዳው የአሳሹ ውሂብ እስኪጸዳ ድረስ ይቆያል።',
        webRef: (id: string) => `አሳሽ #${id.slice(0, 8).toUpperCase()}`,
        showAccount: 'መገለጫ',
        hideAccount: 'መገለጫ ደብቅ',
        reactionsReceived: 'ያገኙት ግብረ መልስ',
        messageLink: 'መልእክት',
        messageLinkHint: 'በእርስዎ ቴሌግራም ውይይት ይከፍታል፤ እርስዎን ያዩዎታል።',
        messageLinkHintNoUsername: 'የተጠቃሚ ስም የለውም፤ ይህ በቴሌግራም መተግበሪያ ውስጥ ብቻ ሊሠራ ይችላል።',
        sendViaBot: 'በቦቱ ላክ',
        botComposerLabel: (who: string) => `ለ${who} በቦቱ የሚላክ መልእክት`,
        botComposerHint: 'ከ@dbusecretbot “ከDBU Secret ቡድን የተላከ መልእክት” በሚል ይደርሳቸዋል፤ ማንነትዎ አይታይም። ቦቱን የጀመሩ ብቻ ይቀበላሉ።',
        botComposerPlaceholder: 'መልእክትዎን ይጻፉ…',
        send: 'ላክ',
        sending: 'በመላክ ላይ…',
        messageDelivered: 'መልእክቱ ደርሷል',
        unknownName: 'ስሙ ገና አልታወቀም',
        noUsername: 'የተጠቃሚ ስም የለም',
        notDelivered: {
          not_started: 'አልደረሰም፤ ይህ ሰው ቦቱን አልጀመረም። በምትኩ “መልእክት”ን ይጠቀሙ።',
          blocked: 'አልደረሰም፤ ይህ ሰው ቦቱን አግዶታል።',
          deleted: 'አልደረሰም፤ የቴሌግራም መለያው ተሰርዟል።',
          unavailable: 'ቴሌግራም ምላሽ አልሰጠም። እንደገና ይሞክሩ።',
        },
        confirmBanWeb: (ref: string) => `${ref} ይታገድ? የአሳሹ ውሂብ እስኪጸዳ ድረስ ኑዛዜ መላክ፣ አስተያየት መስጠትና ምላሽ መስጠት አይችልም።`,
        confirmUnbanWeb: (ref: string) => `${ref} እገዳ ይነሳ?`,
        confirmBanSender: 'የዚህ ኑዛዜ ላኪ ይታገድ? ኑዛዜ መላክ፣ አስተያየት መስጠትና ምላሽ መስጠት አይችልም። ማንነቱ እንደተደበቀ ይቆያል።',
        confirmUnbanSender: 'የዚህ ኑዛዜ ላኪ እገዳ ይነሳ?',
        userSearch: 'ተጠቃሚ ፈልግ',
        userSearchPlaceholder: '@username፣ ስም ወይም የቴሌግራም መለያ ቁጥር',
        noUsersFor: (q: string) => `“${q}” የሚዛመድ መለያ የለም። ስሞችና የተጠቃሚ ስሞች የሚገኙት ሰዎቹ ሚኒ አፑን ከከፈቱ በኋላ ነው።`,
        userFilter: 'የመለያ ሁኔታ',
        allUsers: 'ሁሉም',
        activeUsers: 'ንቁ',
        bannedUsers: 'የታገዱ',
        language: 'ቋንቋ',
        submissions: 'ልጥፎች',
        joined: 'የተቀላቀለበት',
        lastPost: 'የመጨረሻ ልጥፍ',
        banUser: 'አግድ',
        unbanUser: 'እገዳ አንሳ',
        confirmBan: (id: string) => `የቴሌግራም ተጠቃሚ ${id} ይታገድ? ኑዛዜ መላክ፣ አስተያየት መስጠትና ምላሽ መስጠት አይችልም።`,
        confirmUnban: (id: string) => `የቴሌግራም ተጠቃሚ ${id} እገዳ ይነሳ?`,
        noUsers: 'ተጠቃሚ አልተገኘም።',
        previous: 'የቀድሞ',
        next: 'ቀጣይ',
        staffTitle: 'የሰራተኞች መዳረሻ',
        staffDescription: 'አዲስ አስተዳዳሪዎችን ይፍጠሩ፣ የሰራተኞችን ሚና እና መዳረሻ ያስተዳድሩ።',
        botMenuTitle: 'የቴሌግራም ቦት ቁልፎች',
        botMenuDescription: 'የ /start ምናሌ ቁልፎችን ያብሩ ወይም ያጥፉ፣ ስሞቻቸውንም በእንግሊዝኛና በአማርኛ ያስተካክሉ።',
        botButtonOpen: 'መተግበሪያን ክፈት',
        botButtonWrite: 'ምስጢር ጻፍ',
        botButtonPrivacy: 'ግላዊነት',
        botButtonHelp: 'እገዛ',
        botButtonChannel: 'ቻናል',
        botButtonLanguage: 'ቋንቋ ቀይር',
        englishLabel: 'የእንግሊዝኛ ስም',
        amharicLabel: 'የአማርኛ ስም',
        buttonEnabled: 'በምናሌው አሳይ',
        saveBotButtons: 'የቦት ቁልፎችን አስቀምጥ',
        savingBotButtons: 'በማስቀመጥ ላይ…',
        resetBotButtons: 'ነባሪዎችን መልስ',
        botButtonsLoading: 'የቦት ቁልፎችን በመጫን ላይ…',
        staffPassword: 'የይለፍ ቃል (ቢያንስ 8)',
        showPassword: 'አሳይ',
        hidePassword: 'ደብቅ',
        generatePassword: 'ፍጠር',
        copyCredentials: 'የመግቢያ መረጃ ቅዳ',
        credentialsCopied: 'የመግቢያ መረጃ ተቀድቷል',
        credentialsReady: 'የመግቢያ መረጃ ዝግጁ ነው — ከመዝጋትዎ በፊት ይቅዱት',
        resetPassword: 'የይለፍ ቃል ቀይር',
        newPasswordPlaceholder: 'አዲስ የይለፍ ቃል (8+ ቁምፊ)',
        savePassword: 'አስቀምጥ',
        passwordResetDone: 'የይለፍ ቃሉ ተቀይሯል',
        dismissCard: 'ዝጋ',
        role: 'ሚና',
        moderatorRole: 'ገምጋሚ',
        adminRole: 'አስተዳዳሪ',
        createStaff: 'አካውንት ፍጠር',
        creatingStaff: 'በመፍጠር ላይ…',
        enabled: 'ንቁ',
        disabled: 'ተሰናክሏል',
        enableAccount: 'አንቃ',
        disableAccount: 'አቦዝን',
        protectedAccount: 'የተጠበቀ',
        noStaff: 'የሰራተኛ አካውንት የለም።',
        reviewButton: 'ግምገማ ክፈት',
        reviewTitle: 'ምስጢሩን ይገምግሙ',
        reviewIntentPublish: 'ከቴሌግራም የተመረጠው እርምጃ ማጽደቅ ነው። ከግምገማ በኋላ ከታች ያረጋግጡ።',
        reviewIntentReject: 'ከቴሌግራም የተመረጠው እርምጃ ውድቅ ማድረግ ነው። ከታች ምክንያት ይምረጡ።',
        originalText: 'የተላከው ጽሑፍ',
        submittedAt: 'የተላከበት ጊዜ',
        anonymousUser: 'ስም-አልባ ተጠቃሚ',
        reportCount: 'ሪፖርቶች',
        closeReview: 'ግምገማውን ዝጋ',
        confirmDeactivate: (name: string) => `${name} አካውንት ይቦዝን? ወዲያውኑ የአስተዳደር መዳረሻውን ያጣል።`,
        confirmRoleChange: (name: string, role: string) => `የ${name} ሚና ወደ ${role} ይቀየር?`,
        activityTitle: 'የአስተዳደር ታሪክ',
        noActivity: 'የአስተዳደር እንቅስቃሴ የለም።',
        broadcastTitle: 'ለተጠቃሚዎች መልእክት ላክ',
        broadcastDescription: 'ቴሌግራም ቦቱን የጀመሩ ተጠቃሚዎች መልእክቱን ይቀበላሉ።',
        broadcastAudience: 'ተቀባዮች',
        allTelegramUsers: 'ሁሉም የቴሌግራም ተጠቃሚዎች',
        englishUsers: 'እንግሊዝኛ',
        amharicUsers: 'አማርኛ',
        messageTitle: 'ርዕስ',
        messageBody: 'መልእክት',
        confirmBroadcast: 'ለተመረጡት ተጠቃሚዎች መላክን አረጋግጣለሁ',
        sendBroadcast: 'መልእክት ላክ',
        sendingBroadcast: 'በመላክ ላይ…',
        broadcastPreview: 'ቅድመ እይታ',
        targeted: 'ተቀባዮች',
        delivered: 'ደርሷል',
        failed: 'አልተሳካም',
        noRecipients: 'የተመረጠው ቋንቋ ተቀባይ የለውም።',
        processed: 'ተሰርቷል',
        kindReport: 'ሪፖርት',
        kindSubmission: 'አዲስ ኑዛዜ',
        desktopAlerts: 'የዴስክቶፕ ማሳወቂያ',
        soundOn: 'ድምፅ፦ በርቷል',
        soundOff: 'ድምፅ፦ ጠፍቷል',
        autoSyncHint: 'በየ15 ሰከንዱ ራስ-ሰር ማደስን አብራ ወይም አጥፋ',
        toggleTheme: 'ገጽታ ቀይር',
        backToFeed: 'የሚኒ አፑን ገጽ ክፈት',
        unreadAlerts: (n: number) => (n === 1 ? '1 ያልተነበበ ማሳወቂያ' : `${n} ያልተነበቡ ማሳወቂያዎች`),
        noConfessionsYet: 'እስካሁን የገባ ኑዛዜ የለም።',
        queueEmptyTitle: 'በመጠበቅ ላይ ያለ ኑዛዜ የለም',
        queueEmptyBody: 'አዲስ የተማሪዎች ኑዛዜዎች እዚህ በራስ-ሰር ይታያሉ።',
        showLess: 'ያነሰ አሳይ',
        readMore: 'ሙሉውን አንብብ',
        selectedCount: (n: number) => (n === 1 ? '1 ተመርጧል' : `${n} ተመርጠዋል`),
        reportFlag: (n: number) => `${n} ሪፖርት`,
        selectItem: (name: string) => `ምረጥ፦ ${name}`,
        reportsTitle: 'የማህበረሰብ ሪፖርቶች',
        reportsSub: 'ተማሪዎች በሚኒ አፑ ሪፖርት ያደረጓቸው ልጥፎች',
        noOpenReports: 'ክፍት ሪፖርት የለም',
        noResolvedReports: 'የተፈታ ሪፖርት የለም',
        reportsEmptyBody: 'በሚኒ አፑ ሪፖርት የተደረጉ ኑዛዜዎች እዚህ ይታያሉ።',
        detailsLabel: 'ዝርዝር',
        historyTitle: 'የቅርብ ጊዜ ውሳኔዎች',
        historySub: 'በቅርቡ የታተሙ፣ ውድቅ የተደረጉ እና የተወገዱ ኑዛዜዎች',
        historyEmptyTitle: 'እስካሁን ውሳኔ የለም',
        historyEmptyBody: 'የጸደቁ ወይም ውድቅ የተደረጉ ኑዛዜዎች እዚህ ይታያሉ።',
        historyReplies: (count: number) => `ምላሾች (${count})`,
        historyHideReplies: 'ምላሾችን ደብቅ',
        deleteConfession: 'ኑዛዜውን ሰርዝ',
        confirmDeleteConfession: (number: string) =>
          `ኑዛዜ ${number} ይሰረዝ? ከመተግበሪያው ይጠፋል፤ ክፍት ሪፖርቶቹም ይዘጋሉ። መዝገቡ ይቀመጣል።`,
        confessionDeleted: 'ኑዛዜው ተሰርዟል',
        noteShort: 'ማስታወሻ',
        loadingUsers: 'ተጠቃሚዎችን በመጫን ላይ…',
        loadingStaff: 'ሰራተኞችን በመጫን ላይ…',
        unknownAdmin: 'ያልታወቀ አስተዳዳሪ',
        rejectRefOne: (name: string) => `${name} · ምክንያት ይምረጡ ወይም ለማስተካከያ ይመልሱ`,
        rejectRefMany: (n: number) => `${n} የተመረጡ ኑዛዜዎች`,
        slaTargetValue: '< 1 ሰዓት',
        university: 'ደብረ ብርሃን ዩኒቨርሲቲ',
        staffFallback: 'ሰራተኛ',
        clearSearch: 'ፍለጋውን አጽዳ',
        overviewSearchPlaceholder: 'በሰልፍ፣ ሪፖርቶች፣ ታሪክ ወይም ርዕሶች ውስጥ ፈልግ…',
        overviewSearchResults: (n: number) => `${n} ውጤት`,
        reportsSearchPlaceholder: 'በ#ቁጥር፣ ይዘት፣ ዝርዝር ወይም ምክንያት ፈልግ…',
        reportsNoMatch: 'ከፍለጋዎ ጋር የሚዛመድ ሪፖርት የለም።',
        historySearchPlaceholder: 'በ#ቁጥር፣ ይዘት፣ ርዕስ ወይም ማስታወሻ ፈልግ…',
        historyNoMatch: 'ከፍለጋዎ ጋር የሚዛመድ ውሳኔ የለም።',
        historyAllStatuses: 'ሁሉም ሁኔታዎች',
        staffSearchPlaceholder: 'ሰራተኛ ወይም የኦዲት እንቅስቃሴ ፈልግ…',
        staffNoMatch: 'ከፍለጋዎ ጋር የሚዛመድ ሰራተኛ የለም።',
        buttonsSearchPlaceholder: 'ቁልፍን በእንግሊዝኛ ወይም በአማርኛ ፈልግ…',
        buttonsNoMatch: 'ከፍለጋዎ ጋር የሚዛመድ የቦት ቁልፍ የለም።',
      }
    : {
        title: 'Moderation',
        sub: 'DBU Secret · Staff Console',
        signInTitle: 'Staff Console',
        signInSub: 'Sign in with your admin credentials to review incoming confessions.',
        username: 'Username',
        password: 'Password',
        signIn: 'Sign in',
        signingIn: 'Signing in…',
        sections: { overview: 'Overview', queue: 'Queue', reports: 'Reports', history: 'History', replies: 'Replies', users: 'Users', 'bot-admins': 'Bot admins', staff: 'Staff access', broadcast: 'Broadcast', buttons: 'Bot buttons', autopost: 'Auto-post', cleanup: 'Bulk cleanup' },
        sectionSubs: {
          overview: 'What needs you right now',
          queue: 'Review confessions before they go live',
          reports: 'Posts and replies students flagged',
          history: 'Everything already decided',
          replies: 'What people reply, and who wrote it',
          users: 'Who is behind each account, and who has access',
          'bot-admins': 'Add multiple Telegram bot admins and support moderators',
          staff: 'Moderators, admins and what they can do',
          broadcast: 'Message students through the bot',
          buttons: 'Edit the bot menu buttons',
          autopost: 'Choose whether confessions need approval before they appear',
          cleanup: 'Remove confessions by date, month, topic or status',
        },
        navGroups: { moderation: 'Moderation', people: 'People', outreach: 'Outreach' },
        consoleName: 'Admin console',
        more: 'More',
        themeLabel: 'Theme',
        themeLight: 'Light',
        themeDark: 'Dark',
        pending: 'Pending',
        published: 'Published',
        reports: 'Reports',
        last24h: 'Last 24h',
        approvalRate: 'Approval rate',
        oldestWaiting: 'Oldest waiting',
        slaTarget: 'SLA target',
        weekTitle: 'Submissions this week',
        weekSub: 'Tap a day bar to inspect breakdown',
        topicTitle: 'Topic distribution',
        topicSub: 'Share of all confessions by topic',
        attention: 'Needs attention',
        attentionEmpty: 'No pending confessions or open reports',
        openQueue: 'Open moderation queue',
        openReports: 'Open reports',
        slaLine: (v: string) => `Oldest waiting ${v} · SLA target < 1h`,
        changeAutoPost: 'Change',
        search: 'Search text, author or topic',
        allTopics: 'All topics',
        oldest: 'Oldest',
        reported: 'Reports',
        selectAll: 'Select all',
        approve: 'Approve',
        reject: 'Reject',
        revise: 'Request revision',
        dismiss: 'Dismiss',
        remove: 'Remove post',
        reasonTitle: 'Rejection reason',
        noteLabel: 'Moderator note (optional)',
        notePlaceholder: 'Add context for the author or audit log…',
        cancel: 'Cancel',
        notifications: 'Notifications',
        markRead: 'Mark all read',
        noNotifs: 'You are all caught up.',
        refresh: 'Refresh',
        signOut: 'Sign out',
        live: 'Live',
        paused: 'Paused',
        usersTitle: 'User management',
        usersDescription: 'See who is behind each Telegram account, message them, and control access.',
        accountKind: 'Account type',
        kindAll: 'All',
        kindTelegram: 'Telegram accounts',
        kindWeb: 'Web visitors',
        kindAllNote: 'Telegram accounts are verified by Telegram. Web visitors opened the app in a plain browser, so nobody vouches for who they are.',
        kindTelegramNote: 'Verified by Telegram. “Show Telegram account” asks Telegram who is behind one, and every lookup is recorded in the audit log.',
        kindWebNote: 'Opened outside Telegram, so nobody verifies who they are. A ban holds until they clear their browser data.',
        webRef: (id: string) => `Browser #${id.slice(0, 8).toUpperCase()}`,
        showAccount: 'Profile',
        hideAccount: 'Hide profile',
        reactionsReceived: 'Reactions received',
        messageLink: 'Message',
        messageLinkHint: 'Opens a chat in your own Telegram; they will see your account.',
        messageLinkHintNoUsername: 'No @username, so this may only work in the Telegram app.',
        sendViaBot: 'Send via bot',
        botComposerLabel: (who: string) => `Message to ${who} through the bot`,
        botComposerHint: 'It arrives from @dbusecretbot as “Message from the DBU Secret team”, so they won’t see who you are. Only people who pressed Start can receive it.',
        botComposerPlaceholder: 'Write your message…',
        send: 'Send',
        sending: 'Sending…',
        messageDelivered: 'Message delivered',
        unknownName: 'Name not known yet',
        noUsername: 'No @username',
        notDelivered: {
          not_started: 'Not delivered: this person hasn’t pressed Start in the bot. Use “Message” instead.',
          blocked: 'Not delivered: this person blocked the bot.',
          deleted: 'Not delivered: this Telegram account was deleted.',
          unavailable: 'Telegram didn’t answer. Try again.',
        },
        confirmBanWeb: (ref: string) =>
          `Ban ${ref}? This browser will no longer be able to submit, comment or react until its data is cleared.`,
        confirmUnbanWeb: (ref: string) => `Unban ${ref}?`,
        confirmBanSender:
          'Ban the sender of this confession? They will no longer be able to submit, comment or react. Who they are stays hidden.',
        confirmUnbanSender: 'Lift the ban on the sender of this confession?',
        userSearch: 'Search users',
        userSearchPlaceholder: '@username, name or Telegram ID',
        noUsersFor: (q: string) => `No account matches “${q}”. Names and usernames appear once people open the Mini App.`,
        userFilter: 'Account status',
        allUsers: 'All users',
        activeUsers: 'Active',
        bannedUsers: 'Banned',
        language: 'Language',
        submissions: 'Submissions',
        joined: 'Joined',
        lastPost: 'Last submission',
        banUser: 'Ban user',
        unbanUser: 'Unban user',
        confirmBan: (id: string) => `Ban Telegram user ${id}? They will no longer be able to submit, comment or react.`,
        confirmUnban: (id: string) => `Unban Telegram user ${id}?`,
        noUsers: 'No users found.',
        previous: 'Previous',
        next: 'Next',
        staffTitle: 'Staff access',
        staffDescription: 'Create moderator/admin accounts and manage existing staff access.',
        botMenuTitle: 'Telegram bot buttons',
        botMenuDescription: 'Enable or hide buttons in the /start menu and edit their English and Amharic labels.',
        botButtonOpen: 'Open the Mini App',
        botButtonWrite: 'Write a confession',
        botButtonPrivacy: 'Privacy',
        botButtonHelp: 'Help',
        botButtonChannel: 'Channel',
        botButtonLanguage: 'Switch language',
        englishLabel: 'English label',
        amharicLabel: 'Amharic label',
        buttonEnabled: 'Show in menu',
        saveBotButtons: 'Save bot buttons',
        savingBotButtons: 'Saving…',
        resetBotButtons: 'Restore defaults',
        botButtonsLoading: 'Loading bot buttons…',
        staffPassword: 'Password (8 characters minimum)',
        showPassword: 'Show',
        hidePassword: 'Hide',
        generatePassword: 'Generate',
        copyCredentials: 'Copy login details',
        credentialsCopied: 'Login details copied',
        credentialsReady: 'Ready to share — copy these login details now',
        resetPassword: 'Reset password',
        newPasswordPlaceholder: 'New password (8+ chars)',
        savePassword: 'Save',
        passwordResetDone: 'Password updated',
        dismissCard: 'Dismiss',
        role: 'Role',
        moderatorRole: 'Moderator',
        adminRole: 'Admin',
        createStaff: 'Create account',
        creatingStaff: 'Creating…',
        enabled: 'Active',
        disabled: 'Disabled',
        enableAccount: 'Activate',
        disableAccount: 'Deactivate',
        protectedAccount: 'Protected',
        noStaff: 'No staff accounts found.',
        reviewButton: 'Review confession',
        reviewTitle: 'Review this confession',
        reviewIntentPublish: 'Approve was selected in Telegram. Review the post, then confirm below.',
        reviewIntentReject: 'Reject was selected in Telegram. Review the post, then choose a reason below.',
        originalText: 'Submitted text',
        submittedAt: 'Submitted',
        anonymousUser: 'Anonymous user',
        reportCount: 'Reports',
        closeReview: 'Close review',
        confirmDeactivate: (name: string) => `Deactivate ${name}? They will lose admin access immediately.`,
        confirmRoleChange: (name: string, role: string) => `Change ${name}'s role to ${role}?`,
        activityTitle: 'Recent admin activity',
        noActivity: 'No admin activity yet.',
        broadcastTitle: 'Send a message',
        broadcastDescription: 'Only people who have started the Telegram bot can receive messages.',
        broadcastAudience: 'Recipients',
        allTelegramUsers: 'All Telegram users',
        englishUsers: 'English users',
        amharicUsers: 'Amharic users',
        messageTitle: 'Title',
        messageBody: 'Message',
        confirmBroadcast: 'I confirm sending this message to the selected recipients',
        sendBroadcast: 'Send broadcast',
        sendingBroadcast: 'Sending…',
        broadcastPreview: 'Preview',
        targeted: 'Targeted',
        delivered: 'Delivered',
        failed: 'Failed',
        noRecipients: 'There are no recipients in this language group.',
        processed: 'Processed',
        kindReport: 'Report',
        kindSubmission: 'New confession',
        desktopAlerts: 'Desktop alerts',
        soundOn: 'Sound: on',
        soundOff: 'Sound: off',
        autoSyncHint: 'Turn 15-second auto-refresh on or off',
        toggleTheme: 'Switch between light and dark theme',
        backToFeed: 'Open the Mini App feed',
        unreadAlerts: (n: number) => `${n} unread alert${n === 1 ? '' : 's'}`,
        noConfessionsYet: 'No confessions submitted yet.',
        queueEmptyTitle: 'No pending confessions',
        queueEmptyBody: 'New student submissions will appear here automatically.',
        showLess: 'Show less',
        readMore: 'Read full post',
        selectedCount: (n: number) => `${n} selected`,
        reportFlag: (n: number) => `${n} report${n === 1 ? '' : 's'}`,
        selectItem: (name: string) => `Select ${name}`,
        reportsTitle: 'Community reports',
        reportsSub: 'Posts students flagged in the Mini App',
        noOpenReports: 'No open reports',
        noResolvedReports: 'No resolved reports',
        reportsEmptyBody: 'Flagged confessions from the Mini App will show here.',
        detailsLabel: 'Details',
        historyTitle: 'Recent decisions',
        historySub: 'Latest published, rejected and removed confessions',
        historyEmptyTitle: 'No decisions yet',
        historyEmptyBody: 'Approved or rejected confessions appear here.',
        historyReplies: (count: number) => `Replies (${count})`,
        historyHideReplies: 'Hide replies',
        deleteConfession: 'Delete confession',
        confirmDeleteConfession: (number: string) =>
          `Delete confession ${number}? It disappears from the app and its open reports are closed. The record is kept.`,
        confessionDeleted: 'Confession deleted',
        noteShort: 'Note',
        loadingUsers: 'Loading users…',
        loadingStaff: 'Loading staff…',
        unknownAdmin: 'Unknown admin',
        rejectRefOne: (name: string) => `${name} · choose a reason or send back for revision`,
        rejectRefMany: (n: number) => `${n} selected confessions`,
        slaTargetValue: '< 1h',
        university: 'Debre Birhan University',
        staffFallback: 'Staff',
        clearSearch: 'Clear search',
        overviewSearchPlaceholder: 'Quick search queue, reports, history, or topics…',
        overviewSearchResults: (n: number) => `${n} match${n === 1 ? '' : 'es'}`,
        reportsSearchPlaceholder: 'Search #number, post text, details, or reason…',
        reportsNoMatch: 'No reports match your search.',
        historySearchPlaceholder: 'Search #number, text, topic, or moderator note…',
        historyNoMatch: 'No decisions match your search.',
        historyAllStatuses: 'All statuses',
        staffSearchPlaceholder: 'Search staff accounts or recent activity…',
        staffNoMatch: 'No staff accounts match your search.',
        buttonsSearchPlaceholder: 'Search bot buttons by label or key…',
        buttonsNoMatch: 'No bot buttons match your search.',
      };

  const selectedItems = visibleQueue.filter((item) => selectedIds.includes(item.id));
  const shownReports = reportsFilter === 'open' ? openReports : resolvedReports;
  const visibleReports = useMemo(() => {
    const needle = reportsSearch.trim().toLowerCase();
    if (!needle) return shownReports;
    return shownReports.filter((report) => {
      const hay = [
        report.confession?.confessionNumber ? padNum(report.confession.confessionNumber) : '',
        report.confession?.confessionNumber ? String(report.confession.confessionNumber) : '',
        report.confession?.content ?? '',
        report.details ?? '',
        report.reason,
        reasonLabel(report.reason, am),
        report.confession?.category?.nameEn ?? '',
        report.confession?.category?.nameAm ?? '',
        statusLabel(report.status, am),
      ].join(' ').toLowerCase();
      return hay.includes(needle);
    });
  }, [shownReports, reportsSearch, am]);

  const visibleHistory = useMemo(() => {
    const needle = historySearch.trim().toLowerCase();
    return history.filter((item) => {
      if (historyStatus !== 'all' && item.status !== historyStatus) return false;
      if (!needle) return true;
      const hay = [
        item.confessionNumber ? padNum(item.confessionNumber) : '',
        item.confessionNumber ? String(item.confessionNumber) : '',
        item.content,
        item.category?.nameEn ?? '',
        item.category?.nameAm ?? '',
        item.rejectionReason ?? '',
        item.moderatorNote ?? '',
        statusLabel(item.status, am),
      ].join(' ').toLowerCase();
      return hay.includes(needle);
    });
  }, [history, historySearch, historyStatus, am]);

  const visibleStaffAccounts = useMemo(() => {
    const needle = staffSearch.trim().toLowerCase();
    if (!needle) return staffAccounts;
    return staffAccounts.filter((staff) =>
      `${staff.username} ${staff.role} ${staff.isActive ? copy.enabled : copy.disabled}`.toLowerCase().includes(needle),
    );
  }, [staffAccounts, staffSearch, copy.enabled, copy.disabled]);

  const visibleStaffActivity = useMemo(() => {
    const needle = staffSearch.trim().toLowerCase();
    if (!needle) return staffActivity;
    return staffActivity.filter((item) =>
      `${actionLabel(item.action, am)} ${item.admin?.username ?? ''} ${item.entity ?? ''} ${item.entityId ?? ''}`.toLowerCase().includes(needle),
    );
  }, [staffActivity, staffSearch, am]);

  const overviewNeedle = overviewSearch.trim().toLowerCase();
  const visibleTopicMix = useMemo(() => {
    if (!overviewNeedle) return topicMix.slice(0, 6);
    return topicMix.filter((entry) => `${entry.nameEn} ${entry.nameAm} ${entry.slug}`.toLowerCase().includes(overviewNeedle));
  }, [topicMix, overviewNeedle]);

  const visibleNotifications = useMemo(() => {
    if (!overviewNeedle) return notifications.slice(0, 5);
    return notifications.filter((n) => n.body.toLowerCase().includes(overviewNeedle));
  }, [notifications, overviewNeedle]);

  const overviewQuickMatches = useMemo(() => {
    if (!overviewNeedle) return [] as { id: string; badge: string; text: string; targetSection: Section }[];
    const matches: { id: string; badge: string; text: string; targetSection: Section }[] = [];
    for (const item of queue) {
      if (`${item.content} ${item.id} ${item.category?.nameEn ?? ''} ${item.category?.nameAm ?? ''}`.toLowerCase().includes(overviewNeedle)) {
        matches.push({ id: `q-${item.id}`, badge: copy.sections.queue, text: item.content, targetSection: 'queue' });
      }
      if (matches.length >= 6) break;
    }
    for (const r of [...openReports, ...resolvedReports]) {
      const hay = `${r.confession?.confessionNumber ?? ''} ${r.confession?.content ?? ''} ${r.details ?? ''} ${reasonLabel(r.reason, am)}`.toLowerCase();
      if (hay.includes(overviewNeedle)) {
        matches.push({
          id: `r-${r.id}`,
          badge: copy.sections.reports,
          text: `${r.confession?.confessionNumber ? `${padNum(r.confession.confessionNumber)} · ` : ''}${r.confession?.content || reasonLabel(r.reason, am)}`,
          targetSection: 'reports',
        });
      }
      if (matches.length >= 10) break;
    }
    for (const h of history) {
      const hay = `${h.confessionNumber ?? ''} ${h.content} ${h.category?.nameEn ?? ''} ${h.rejectionReason ?? ''}`.toLowerCase();
      if (hay.includes(overviewNeedle)) {
        matches.push({
          id: `h-${h.id}`,
          badge: copy.sections.history,
          text: `${h.confessionNumber ? `${padNum(h.confessionNumber)} · ` : ''}${h.content}`,
          targetSection: 'history',
        });
      }
      if (matches.length >= 14) break;
    }
    return matches;
  }, [overviewNeedle, queue, openReports, resolvedReports, history, copy.sections.queue, copy.sections.reports, copy.sections.history, am]);
  const canManageStaff = adminProfile?.role === 'super_admin';
  const canManageUsers = adminProfile?.role === 'admin' || canManageStaff;
  const canBroadcast = canManageUsers;
  const canOpenSection = (key: Section) => roleCanOpen(adminProfile?.role, key);
  const navCount = (key: Section) => (key === 'queue' ? queue.length : key === 'reports' ? openReports.length : 0);
  // The phone tab bar keeps the four pages used most; everything else sits behind "More".
  const primaryTabs: Section[] = canManageUsers ? ['overview', 'queue', 'reports', 'users'] : ['overview', 'queue', 'reports', 'history'];
  const moreSections = NAV_GROUPS.flatMap((group) => group.sections).filter((key) => canOpenSection(key) && !primaryTabs.includes(key));
  const goToSection = (key: Section) => {
    setSection(key);
    setMoreOpen(false);
    window.scrollTo({ top: 0 });
  };
  const userPages = Math.max(1, Math.ceil(managedUsersTotal / 25));
  const botMenuDirty = JSON.stringify(botMenuConfig.buttons) !== JSON.stringify(botMenuSaved.buttons);
  // The server refuses a menu with both Open and Write switched off.
  const botMenuPrimaryOff = !botMenuConfig.buttons.some((button) => (button.id === 'open' || button.id === 'write') && button.enabled);
  const botButtonNames: Record<BotMenuButtonId, string> = {
    open: copy.botButtonOpen,
    write: copy.botButtonWrite,
    privacy: copy.botButtonPrivacy,
    help: copy.botButtonHelp,
    channel: copy.botButtonChannel,
    language: copy.botButtonLanguage,
  };

  if (!token) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="auth-top">
            <div className="brand-lockup">
              <img className="brand-logo" src={LOGO_SRC} alt="DBU Secret" />
              <div>
                <div className="brand-eyebrow">{copy.university}</div>
                <div className="brand-title">DBU Secret</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="pill-btn" onClick={() => setLang(am ? 'en' : 'am')}>
                {am ? 'EN' : 'አማ'}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
                aria-label={copy.toggleTheme}
              >
                <ThemeIcon theme={theme} />
              </button>
            </div>
          </div>

          <h1 className="auth-title">
            {copy.signInTitle}. <em>{am ? 'በሚስጥር' : 'Staff'}</em>
          </h1>
          <p className="auth-sub">{copy.signInSub}</p>

          <form className="auth-form" onSubmit={handleLogin}>
            <div className="field">
              <label htmlFor="admin-username">{copy.username}</label>
              <input
                id="admin-username"
                name="username"
                className="field-input"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoComplete="username"
              />
            </div>
            <div className="field">
              <label htmlFor="admin-password">{copy.password}</label>
              <input
                id="admin-password"
                name="password"
                className="field-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>
            {loginError && (
              <div style={{ color: 'var(--danger)', fontSize: 13, fontWeight: 600 }} role="alert">
                {loginError}
              </div>
            )}
            <button type="submit" className="admin-cta" disabled={loggingIn}>
              {loggingIn ? copy.signingIn : copy.signIn}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar" aria-label={copy.title}>
        <a href="/" className="sidebar-brand" title={copy.backToFeed}>
          <img className="brand-logo" width={34} height={34} src={LOGO_SRC} alt="" />
          <span>
            <strong>DBU Secret</strong>
            <small>{copy.consoleName}</small>
          </span>
        </a>
        <nav className="sidebar-nav" aria-label={copy.title}>
          {NAV_GROUPS.map((group) => {
            const keys = group.sections.filter(canOpenSection);
            if (keys.length === 0) return null;
            return (
              <div className="sidebar-group" key={group.id}>
                <span className="sidebar-group-label">{copy.navGroups[group.id]}</span>
                {keys.map((key) => (
                  <button
                    type="button"
                    key={key}
                    className="admin-nav-btn"
                    aria-current={section === key ? 'page' : undefined}
                    onClick={() => goToSection(key)}
                  >
                    <SectionIcon name={key} />
                    <span className="admin-nav-label">{copy.sections[key]}</span>
                    {navCount(key) > 0 && <i>{navCount(key)}</i>}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-account">
          <span className="sidebar-avatar" aria-hidden="true">{initialsOf(adminProfile?.username ?? '?')}</span>
          <span className="sidebar-account-text">
            <strong>{adminProfile?.username ?? copy.staffFallback}</strong>
            <small>{adminProfile ? roleLabel(adminProfile.role, am) : ''}</small>
          </span>
          <button type="button" className="icon-btn" onClick={signOut} aria-label={copy.signOut} title={copy.signOut}>
            <LogoutIcon />
          </button>
        </div>
      </aside>

      <div className="admin-main">
      <header className="admin-topbar" ref={headerRef}>
        <div className="admin-topbar-inner">
          <a href="/" className="icon-btn topbar-brand" aria-label={copy.backToFeed} title={copy.backToFeed}>
            <img className="brand-logo" style={{ width: 28, height: 28 }} src={LOGO_SRC} alt="" />
          </a>
          <div className="admin-head-text">
            <h1>{copy.sections[section]}</h1>
            <span>{copy.sectionSubs[section]}</span>
          </div>

          <div className="admin-topbar-right">
            <button
              type="button"
              className="live-pill"
              data-live={liveSync}
              onClick={() => setLiveSync((v) => !v)}
              title={copy.autoSyncHint}
            >
              <span className="live-dot" aria-hidden="true" />
              <span className="live-label">{liveSync ? copy.live : copy.paused}</span>
              {lastSync && <span className="live-time">{lastSync.toLocaleTimeString(am ? 'am-ET' : [], { hour: '2-digit', minute: '2-digit' })}</span>}
            </button>

            <div className="bell-wrap" ref={notifBoxRef}>
              <button
                type="button"
                className="icon-btn"
                aria-label={copy.notifications}
                aria-expanded={notifOpen}
                onClick={() => setNotifOpen((v) => !v)}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                {unreadCount > 0 && <span className="bell-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>}
              </button>

              {notifOpen && (
                <div className="notif-popover" role="region" aria-label={copy.notifications}>
                  <div className="notif-head">
                    <strong>{copy.notifications} ({unreadCount})</strong>
                    {unreadCount > 0 && (
                      <button type="button" className="pill-btn" style={{ height: 28, fontSize: 11.5 }} onClick={markAllRead}>
                        {copy.markRead}
                      </button>
                    )}
                  </div>
                  <div className="notif-controls">
                    {typeof Notification !== 'undefined' && desktopPerm !== 'granted' && (
                      <button type="button" className="pill-btn" style={{ height: 28, fontSize: 11.5 }} onClick={() => void enableDesktopAlerts()}>
                        {copy.desktopAlerts}
                      </button>
                    )}
                    <button type="button" className="pill-btn" style={{ height: 28, fontSize: 11.5 }} onClick={() => setSoundOn((s) => !s)}>
                      {soundOn ? copy.soundOn : copy.soundOff}
                    </button>
                  </div>
                  <div className="notif-list">
                    {notifications.length === 0 ? (
                      <div style={{ padding: 20, textAlign: 'center', color: 'var(--tg-hint)', fontSize: 12.5 }}>{copy.noNotifs}</div>
                    ) : (
                      notifications.slice(0, 20).map((n) => (
                        <button
                          type="button"
                          key={n.id}
                          className="notif-item"
                          data-unread={n.unread}
                          onClick={() => openNotification(n)}
                        >
                          <div className="notif-item-top">
                            <span className="notif-kind" data-kind={n.kind}>
                              <KindIcon kind={n.kind} />
                              {n.kind === 'report' ? copy.kindReport : copy.kindSubmission}
                            </span>
                            <span>{relTime(n.at, am)}</span>
                          </div>
                          <div className="notif-item-title">{n.title}</div>
                          <div className="notif-item-body">{n.body}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              className="pill-btn topbar-refresh"
              onClick={() => {
                void loadAll(token, false);
                setSectionRefresh((value) => value + 1);
              }}
              aria-label={copy.refresh}
            >
              <RefreshIcon size={15} />
              <span>{copy.refresh}</span>
            </button>
            <button type="button" className="pill-btn topbar-wide" onClick={() => setLang(am ? 'en' : 'am')}>
              {am ? 'EN' : 'አማ'}
            </button>
            <button type="button" className="icon-btn topbar-wide" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={copy.toggleTheme}>
              <ThemeIcon theme={theme} />
            </button>
          </div>
        </div>
      </header>

      <main className="admin-body">
        {error && (
          <div className="admin-card" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }} role="alert">
            {error}
          </div>
        )}

        {section === 'users' && canManageUsers && (
          <section className="admin-card">
            <div className="admin-card-head">
              <div>
                <h2>{copy.usersTitle}</h2>
                <span>{copy.usersDescription}</span>
              </div>
              <span className="admin-card-value">{managedUsersTotal}</span>
            </div>

            <div className="admin-seg user-kind-tabs" role="tablist" aria-label={copy.accountKind}>
              {(['all', 'telegram', 'web'] as UserKind[]).map((key) => (
                <button
                  type="button"
                  key={key}
                  role="tab"
                  aria-selected={usersKind === key}
                  className="admin-seg-btn"
                  onClick={() => {
                    setUsersKind(key);
                    setUsersPage(1);
                  }}
                >
                  <span>{key === 'all' ? copy.kindAll : key === 'telegram' ? copy.kindTelegram : copy.kindWeb}</span>
                  {userCounts && (
                    <span className="admin-seg-count">
                      {key === 'all' ? userCounts.telegram + userCounts.web : userCounts[key]}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <p className="user-kind-note">
              {usersKind === 'telegram' ? copy.kindTelegramNote : usersKind === 'web' ? copy.kindWebNote : copy.kindAllNote}
            </p>

            <div className="user-toolbar">
              <label className="field user-search-field">
                <span>{copy.userSearch}</span>
                <input
                  className="field-input"
                  type="search"
                  value={usersSearch}
                  maxLength={64}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={copy.userSearchPlaceholder}
                  onChange={(e) => {
                    setUsersSearch(e.target.value.slice(0, 64));
                    setUsersPage(1);
                  }}
                />
              </label>
              <label className="field user-status-field">
                <span>{copy.userFilter}</span>
                <select
                  className="field-input"
                  value={usersStatus}
                  onChange={(e) => {
                    setUsersStatus(e.target.value as 'all' | 'active' | 'banned');
                    setUsersPage(1);
                  }}
                >
                  <option value="all">{copy.allUsers}</option>
                  <option value="active">{copy.activeUsers}</option>
                  <option value="banned">{copy.bannedUsers}</option>
                </select>
              </label>
            </div>

            {usersLoading ? (
              <div className="admin-empty" role="status">{copy.loadingUsers}</div>
            ) : managedUsers.length === 0 ? (
              <div className="admin-empty">
                <strong>{copy.noUsers}</strong>
                {usersSearch.trim() ? copy.noUsersFor(usersSearch.trim()) : copy.usersDescription}
              </div>
            ) : (
              <div className="managed-user-list">
                {managedUsers.map((user) => {
                  const lookup = accountLookups[user.id];
                  const draft = botMessages[user.id];
                  const panelId = `tg-account-${user.id}`;
                  const composerId = `bot-message-${user.id}`;
                  const telegram = user.kind === 'telegram';
                  const title = telegram ? user.name ?? (user.username ? `@${user.username}` : copy.unknownName) : copy.webRef(user.id);
                  const chatLink = user.username
                    ? `https://t.me/${encodeURIComponent(user.username)}`
                    : user.telegramId
                      ? `tg://user?id=${encodeURIComponent(user.telegramId)}`
                      : null;
                  return (
                    <article className="managed-user-row" key={user.id} data-kind={user.kind} data-banned={user.isBanned}>
                      <div className="managed-user-main">
                        <span className="user-avatar" data-kind={user.kind} aria-hidden="true">
                          {telegram ? initialsOf(user.name ?? user.username ?? '#') : <GlobeIcon />}
                        </span>
                        <div className="managed-user-id">
                          <div className="managed-user-title">
                            <strong data-unknown={telegram && !user.name && !user.username}>{title}</strong>
                            <span className="managed-user-state" data-banned={user.isBanned}>
                              {user.isBanned ? copy.bannedUsers : copy.activeUsers}
                            </span>
                          </div>
                          <div className="managed-user-sub">
                            <KindBadge kind={user.kind} am={am} />
                            {telegram && (
                              user.username ? (
                                <a className="user-handle" href={`https://t.me/${encodeURIComponent(user.username)}`} target="_blank" rel="noopener noreferrer">
                                  @{user.username}
                                </a>
                              ) : (
                                <span className="user-handle" data-none="true">{copy.noUsername}</span>
                              )
                            )}
                            {user.telegramId && <span className="user-tgid">ID {user.telegramId}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="managed-user-meta">
                        <span>{copy.reactionsReceived}: {user.reactions.toLocaleString()}</span>
                        <span>{copy.language}: {user.language.toUpperCase()}</span>
                        <span data-warn={user.posts.rejected + user.posts.removed > 0}>
                          {copy.submissions}: {postsSummary(user.posts, am)}
                        </span>
                        <span>{copy.joined}: {shortDate(user.createdAt, am)}</span>
                        <span>{copy.lastPost}: {user.lastSubmitAt ? shortDate(user.lastSubmitAt, am) : '—'}</span>
                      </div>
                      <div className="managed-user-actions">
                        {telegram && chatLink && (
                          <a
                            className="pill-btn user-action-btn"
                            data-tone="tg"
                            href={chatLink}
                            target={user.username ? '_blank' : undefined}
                            rel="noopener noreferrer"
                            title={user.username ? copy.messageLinkHint : copy.messageLinkHintNoUsername}
                          >
                            <ChatIcon />
                            <span>{copy.messageLink}</span>
                            <span aria-hidden="true">↗</span>
                          </a>
                        )}
                        {telegram && (
                          <button
                            type="button"
                            className="pill-btn user-action-btn"
                            aria-expanded={Boolean(draft)}
                            aria-controls={draft ? composerId : undefined}
                            onClick={() => (draft ? closeBotMessage(user.id) : openBotMessage(user.id))}
                          >
                            <BotIcon />
                            <span>{copy.sendViaBot}</span>
                          </button>
                        )}
                        {telegram && (
                          <button
                            type="button"
                            className="pill-btn user-action-btn user-lookup-btn"
                            aria-expanded={Boolean(lookup)}
                            aria-controls={lookup ? panelId : undefined}
                            disabled={lookup?.status === 'loading'}
                            onClick={() => (lookup ? hideTelegramAccount(user.id) : void lookUpTelegramAccount(user))}
                          >
                            <ProfileIcon />
                            <span>{lookup ? copy.hideAccount : copy.showAccount}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className={`mod-btn user-ban-btn ${user.isBanned ? 'mod-btn-approve' : 'mod-btn-reject'}`}
                          onClick={() => void changeUserBan(user)}
                        >
                          {user.isBanned ? copy.unbanUser : copy.banUser}
                        </button>
                      </div>
                      {botComposer(user.id, title, composerId)}
                      {lookup && (
                        <TelegramAccountPanel
                          id={panelId}
                          lookup={lookup}
                          am={am}
                          onRetry={() => void lookUpTelegramAccount(user)}
                        />
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            <div className="user-pagination">
              <span>{managedUsersTotal} · {usersPage}/{userPages}</span>
              <div>
                <button type="button" className="pill-btn" disabled={usersPage <= 1 || usersLoading} onClick={() => setUsersPage((page) => page - 1)}>
                  {copy.previous}
                </button>
                <button type="button" className="pill-btn" disabled={usersPage >= userPages || usersLoading} onClick={() => setUsersPage((page) => page + 1)}>
                  {copy.next}
                </button>
              </div>
            </div>
          </section>
        )}

        {section === 'bot-admins' && canManageUsers && token && (
          <BotAdminsSection
            token={token}
            lang={lang}
            canManageFullAdmins={canManageStaff}
            refreshTrigger={sectionRefresh}
            onUnauthorized={signOut}
            onToast={showToast}
            onError={setError}
          />
        )}

        {section === 'staff' && canManageStaff && (
          <section className="admin-card">
            <div className="admin-card-head">
              <div>
                <h2>{copy.staffTitle}</h2>
                <span>{copy.staffDescription}</span>
              </div>
              <span className="admin-card-value">{staffAccounts.length}</span>
            </div>

            <form className="staff-create-form" onSubmit={(e) => void createStaffAccount(e)}>
              <label className="field">
                <span>{copy.username}</span>
                <input
                  className="field-input"
                  value={staffUsername}
                  minLength={3}
                  maxLength={32}
                  placeholder="e.g. abebe.mod"
                  onChange={(e) => setStaffUsername(e.target.value)}
                  autoComplete="off"
                  required
                />
              </label>
              <label className="field">
                <span>{copy.staffPassword}</span>
                <div className="staff-password-wrap">
                  <input
                    className="field-input"
                    type={staffPasswordVisible ? 'text' : 'password'}
                    value={staffPassword}
                    minLength={8}
                    maxLength={128}
                    placeholder={am ? '8+ ቁምፊ ወይም “ፍጠር” ይንኩ' : '8+ chars or tap Generate'}
                    onChange={(e) => setStaffPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="pill-btn staff-pw-btn"
                    onClick={() => setStaffPasswordVisible((v) => !v)}
                  >
                    {staffPasswordVisible ? copy.hidePassword : copy.showPassword}
                  </button>
                  <button
                    type="button"
                    className="pill-btn staff-pw-btn"
                    onClick={() => {
                      setStaffPassword(generateStaffPassword());
                      setStaffPasswordVisible(true);
                    }}
                  >
                    {copy.generatePassword}
                  </button>
                </div>
              </label>
              <label className="field">
                <span>{copy.role}</span>
                <select className="field-input" value={staffRole} onChange={(e) => setStaffRole(e.target.value as 'moderator' | 'admin')}>
                  <option value="moderator">{copy.moderatorRole}</option>
                  <option value="admin">{copy.adminRole}</option>
                </select>
              </label>
              <button type="submit" className="admin-cta" disabled={staffSaving}>
                {staffSaving ? copy.creatingStaff : copy.createStaff}
              </button>
            </form>

            {staffCredentials && (
              <div className="staff-credentials-card" role="status">
                <div className="staff-credentials-head">
                  <strong>{copy.credentialsReady}</strong>
                  <div className="staff-credentials-actions">
                    <button type="button" className="admin-cta" onClick={() => void copyStaffCredentials(staffCredentials)}>
                      {copy.copyCredentials}
                    </button>
                    <button type="button" className="pill-btn" onClick={() => setStaffCredentials(null)}>
                      {copy.dismissCard}
                    </button>
                  </div>
                </div>
                <div className="staff-credentials-values">
                  <span>{copy.username}: <code>{staffCredentials.username}</code></span>
                  <span>{am ? 'የይለፍ ቃል' : 'Password'}: <code>{staffCredentials.password}</code></span>
                  <span>{copy.role}: <code>{roleLabel(staffCredentials.role, am)}</code></span>
                </div>
              </div>
            )}

            <div className="admin-section-search">
              <AdminSearchField
                value={staffSearch}
                onChange={setStaffSearch}
                placeholder={copy.staffSearchPlaceholder}
                clearLabel={copy.clearSearch}
              />
            </div>

            <div className="staff-account-list">
              {staffLoading ? (
                <div className="admin-empty" role="status">{copy.loadingStaff}</div>
              ) : staffAccounts.length === 0 ? (
                <div className="admin-empty">
                  <strong>{copy.noStaff}</strong>
                  {copy.staffDescription}
                </div>
              ) : visibleStaffAccounts.length === 0 ? (
                <div className="admin-empty">{copy.staffNoMatch}</div>
              ) : visibleStaffAccounts.map((staff) => {
                const protectedAccount = staff.role === 'super_admin';
                const resetting = resetTargetId === staff.id;
                return (
                  <article className="staff-account-row" key={staff.id}>
                    <div className="staff-account-main">
                      <strong>{staff.username}</strong>
                      <span className="staff-account-state" data-active={staff.isActive}>
                        {staff.isActive ? copy.enabled : copy.disabled}
                      </span>
                      {protectedAccount && <span className="staff-protected">{copy.protectedAccount}</span>}
                    </div>
                    {protectedAccount ? (
                      <div className="field staff-role-select">
                        <span>{copy.role}</span>
                        <span className="staff-role-fixed">{am ? 'ዋና አስተዳዳሪ' : 'Super admin'}</span>
                      </div>
                    ) : (
                      <label className="field staff-role-select">
                        <span>{copy.role}</span>
                        <select
                          className="field-input"
                          value={staff.role === 'admin' ? 'admin' : 'moderator'}
                          disabled={staffBusyId === staff.id}
                          onChange={(e) => void updateStaffAccount(staff, { role: e.target.value as 'moderator' | 'admin' })}
                        >
                          <option value="moderator">{copy.moderatorRole}</option>
                          <option value="admin">{copy.adminRole}</option>
                        </select>
                      </label>
                    )}
                    <div className="staff-account-actions">
                      {!protectedAccount && (
                        <button
                          type="button"
                          className="pill-btn"
                          disabled={staffBusyId === staff.id}
                          onClick={() => {
                            if (resetting) {
                              setResetTargetId(null);
                              setResetPasswordValue('');
                            } else {
                              setResetTargetId(staff.id);
                              setResetPasswordValue('');
                              setResetPasswordVisible(false);
                            }
                          }}
                        >
                          {resetting ? copy.cancel : copy.resetPassword}
                        </button>
                      )}
                      <button
                        type="button"
                        className="pill-btn"
                        disabled={protectedAccount || staffBusyId === staff.id}
                        onClick={() => void updateStaffAccount(staff, { isActive: !staff.isActive })}
                      >
                        {staffBusyId === staff.id ? '…' : staff.isActive ? copy.disableAccount : copy.enableAccount}
                      </button>
                    </div>
                    {resetting && !protectedAccount && (
                      <form
                        className="staff-reset-bar"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void updateStaffAccount(staff, { password: resetPasswordValue });
                        }}
                      >
                        <div className="staff-password-wrap">
                          <input
                            className="field-input"
                            type={resetPasswordVisible ? 'text' : 'password'}
                            value={resetPasswordValue}
                            minLength={8}
                            maxLength={128}
                            placeholder={copy.newPasswordPlaceholder}
                            onChange={(e) => setResetPasswordValue(e.target.value)}
                            autoComplete="new-password"
                            required
                          />
                          <button
                            type="button"
                            className="pill-btn staff-pw-btn"
                            onClick={() => setResetPasswordVisible((v) => !v)}
                          >
                            {resetPasswordVisible ? copy.hidePassword : copy.showPassword}
                          </button>
                          <button
                            type="button"
                            className="pill-btn staff-pw-btn"
                            onClick={() => {
                              setResetPasswordValue(generateStaffPassword());
                              setResetPasswordVisible(true);
                            }}
                          >
                            {copy.generatePassword}
                          </button>
                        </div>
                        <button type="submit" className="admin-cta" disabled={staffBusyId === staff.id || resetPasswordValue.length < 8}>
                          {copy.savePassword}
                        </button>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>

            <div className="staff-activity">
              <h3>{copy.activityTitle}</h3>
              {visibleStaffActivity.length === 0 ? (
                <p className="admin-empty">{staffSearch.trim() ? copy.staffNoMatch : copy.noActivity}</p>
              ) : (
                visibleStaffActivity.map((item) => (
                  <div
                    className="staff-activity-row"
                    key={item.id}
                    /* The record reference stays available on hover for audits, without cluttering the row. */
                    title={[item.entity, item.entityId].filter(Boolean).join(' ') || undefined}
                  >
                    <strong>{actionLabel(item.action, am)}</strong>
                    <span>{item.admin?.username ?? copy.unknownAdmin}</span>
                    <time dateTime={item.createdAt} title={fullDateTime(item.createdAt, am)}>
                      {whenLabel(item.createdAt, am)}
                    </time>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {section === 'buttons' && canManageUsers && (
          <section className="admin-card">
            <div className="admin-card-head">
              <div>
                <h2>{copy.botMenuTitle}</h2>
                <span>{copy.botMenuDescription}</span>
              </div>
            </div>

            {botMenuLoading ? (
              <div className="admin-empty" role="status">{copy.botButtonsLoading}</div>
            ) : (
              <>
                <BotMenuStyles lang={lang} current={botMenuConfig} disabled={botMenuSaving} onApply={setBotMenuConfig} />
                <div className="outreach-split">
                  <form className="bot-menu-form" onSubmit={(e) => void saveBotMenu(e)}>
                    <div className="admin-section-search">
                      <AdminSearchField
                        value={buttonsSearch}
                        onChange={setButtonsSearch}
                        placeholder={copy.buttonsSearchPlaceholder}
                        clearLabel={copy.clearSearch}
                      />
                    </div>
                    <div className="bot-menu-button-list">
                      {(() => {
                        const needle = buttonsSearch.trim().toLowerCase();
                        const shownButtons = !needle
                          ? botMenuConfig.buttons
                          : botMenuConfig.buttons.filter((button) =>
                              `${button.id} ${botButtonNames[button.id]} ${button.labelEn} ${button.labelAm}`.toLowerCase().includes(needle),
                            );
                        if (shownButtons.length === 0) {
                          return <div className="admin-empty">{copy.buttonsNoMatch}</div>;
                        }
                        return shownButtons.map((button) => (
                        <article className="bot-menu-button-row" key={button.id} data-off={!button.enabled}>
                          <label className="bot-menu-toggle">
                            <input
                              type="checkbox"
                              checked={button.enabled}
                              disabled={botMenuSaving}
                              onChange={(e) => updateBotMenuButton(button.id, { enabled: e.target.checked })}
                            />
                            <span>
                              <strong>{botButtonNames[button.id]}</strong>
                              <small>{copy.buttonEnabled}</small>
                            </span>
                          </label>
                          <label className="field">
                            <span>
                              {copy.englishLabel}
                              <small className="bot-label-count">{button.labelEn.length}/64</small>
                            </span>
                            <input
                              className="field-input"
                              value={button.labelEn}
                              maxLength={64}
                              required
                              disabled={botMenuSaving}
                              onChange={(e) => updateBotMenuButton(button.id, { labelEn: e.target.value })}
                            />
                          </label>
                          <label className="field">
                            <span>
                              {copy.amharicLabel}
                              <small className="bot-label-count">{button.labelAm.length}/64</small>
                            </span>
                            <input
                              className="field-input"
                              value={button.labelAm}
                              maxLength={64}
                              required
                              disabled={botMenuSaving}
                              onChange={(e) => updateBotMenuButton(button.id, { labelAm: e.target.value })}
                            />
                          </label>
                        </article>
                        ));
                      })()}
                    </div>
                    {botMenuPrimaryOff && <p className="outreach-warning" role="alert">{outreach.primaryOff}</p>}
                    <div className="bot-menu-actions">
                      <button
                        type="submit"
                        className="admin-cta"
                        disabled={botMenuSaving || botMenuLoading || !botMenuDirty || botMenuPrimaryOff}
                      >
                        {botMenuSaving ? copy.savingBotButtons : copy.saveBotButtons}
                      </button>
                      <button
                        type="button"
                        className="pill-btn"
                        disabled={botMenuSaving || !botMenuDirty}
                        onClick={() => setBotMenuConfig({ buttons: botMenuSaved.buttons.map((button) => ({ ...button })) })}
                      >
                        {outreach.undoChanges}
                      </button>
                      <button
                        type="button"
                        className="pill-btn"
                        disabled={botMenuSaving}
                        onClick={() => setBotMenuConfig({
                          buttons: DEFAULT_BOT_MENU_CONFIG.buttons.map((button) => ({ ...button })),
                        })}
                      >
                        {copy.resetBotButtons}
                      </button>
                      <span className="draft-status-state" data-dirty={botMenuDirty}>
                        {botMenuDirty ? outreach.unsaved : outreach.saved}
                      </span>
                    </div>
                  </form>
                  <aside className="outreach-aside">
                    <BotMenuPreview lang={lang} config={botMenuConfig} />
                  </aside>
                </div>
              </>
            )}
          </section>
        )}

        {section === 'broadcast' && canBroadcast && (
          <section className="admin-card broadcast-card">
            <div className="admin-card-head">
              <div>
                <h2>{copy.broadcastTitle}</h2>
                <span>{copy.broadcastDescription}</span>
              </div>
              <span className="admin-card-value">
                {broadcastLoading ? '…' : (broadcastCounts?.[broadcastAudience] ?? 0)}
              </span>
            </div>

            <div className="outreach-top">
              <TemplatePicker lang={lang} disabled={broadcastSending} onPick={pickTemplate} />
              <DraftsPanel
                lang={lang}
                items={broadcastDrafts.items}
                loading={broadcastDrafts.loading}
                busy={broadcastDrafts.busy || broadcastSending}
                openId={openDraft?.id ?? null}
                onOpen={openSavedDraft}
                onDelete={(draft) => void deleteBroadcastDraft(draft)}
              />
            </div>

            <div className="outreach-split">
              <form className="broadcast-form" onSubmit={(e) => void sendBroadcast(e)}>
                <div className="draft-status">
                  <strong className="draft-status-name">
                    {openDraft ? outreach.editingDraft(openDraft.title || outreach.untitled) : outreach.newMessage}
                  </strong>
                  {broadcastHasText && (
                    <span className="draft-status-state" data-dirty={broadcastDirty}>
                      {broadcastDirty ? outreach.unsaved : outreach.saved}
                    </span>
                  )}
                  {(openDraft || broadcastHasText) && (
                    <button type="button" className="pill-btn" disabled={broadcastSending} onClick={startNewBroadcast}>
                      {outreach.newMessage}
                    </button>
                  )}
                </div>

                <div className="field">
                  <span>{copy.broadcastAudience}</span>
                  <div className="admin-seg broadcast-audience" role="tablist" aria-label={copy.broadcastAudience}>
                    {(['all', 'en', 'am'] as BroadcastAudience[]).map((key) => (
                      <button
                        type="button"
                        key={key}
                        role="tab"
                        aria-selected={broadcastAudience === key}
                        className="admin-seg-btn"
                        disabled={broadcastSending}
                        onClick={() => {
                          setBroadcastAudience(key);
                          setBroadcastConfirmed(false);
                          setBroadcastResult(null);
                        }}
                      >
                        <span>{key === 'all' ? copy.allTelegramUsers : key === 'en' ? copy.englishUsers : copy.amharicUsers}</span>
                        {broadcastCounts && <span className="admin-seg-count">{broadcastCounts[key]}</span>}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="field">
                  <span>{copy.messageTitle}</span>
                  <input
                    className="field-input"
                    value={broadcastTitle}
                    maxLength={100}
                    onChange={(e) => {
                      setBroadcastTitle(e.target.value);
                      setBroadcastConfirmed(false);
                      setBroadcastResult(null);
                    }}
                    required
                  />
                  <small className="broadcast-count">{broadcastTitle.length}/100</small>
                </label>
                <label className="field">
                  <span>{copy.messageBody}</span>
                  <textarea
                    className="broadcast-textarea"
                    value={broadcastMessage}
                    maxLength={3900}
                    rows={9}
                    onChange={(e) => {
                      setBroadcastMessage(e.target.value);
                      setBroadcastConfirmed(false);
                      setBroadcastResult(null);
                    }}
                    required
                  />
                  <small className="broadcast-count">{broadcastMessage.length}/3900</small>
                </label>

                <BlanksWarning lang={lang} blanks={broadcastBlanks} />

                <div className="draft-actions">
                  <button
                    type="button"
                    className="pill-btn"
                    disabled={!broadcastHasText || broadcastDrafts.busy || broadcastSending || (openDraft !== null && !broadcastDirty)}
                    onClick={() => void saveBroadcastDraft(false)}
                  >
                    {broadcastDrafts.busy ? outreach.savingDraft : outreach.saveDraft}
                  </button>
                  {openDraft && (
                    <button
                      type="button"
                      className="pill-btn"
                      disabled={!broadcastHasText || broadcastDrafts.busy || broadcastSending}
                      onClick={() => void saveBroadcastDraft(true)}
                    >
                      {outreach.saveAsNew}
                    </button>
                  )}
                </div>

                <label className="broadcast-confirm">
                  <input
                    type="checkbox"
                    checked={broadcastConfirmed}
                    onChange={(e) => setBroadcastConfirmed(e.target.checked)}
                  />
                  <span>{copy.confirmBroadcast}</span>
                </label>

                {broadcastCounts?.[broadcastAudience] === 0 && !broadcastLoading && (
                  <p className="broadcast-empty">{copy.noRecipients}</p>
                )}

                {broadcastSending && broadcastProgress && (
                  <div className="broadcast-live-progress" role="status" aria-live="polite">
                    <div className="broadcast-progress-label">
                      <strong>{copy.sendingBroadcast}</strong>
                      <span>{broadcastProgress.processed}/{broadcastProgress.targeted}</span>
                    </div>
                    <div
                      className="broadcast-progress-track"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={broadcastProgress.targeted}
                      aria-valuenow={broadcastProgress.processed}
                    >
                      <i
                        style={{
                          width: `${broadcastProgress.targeted
                            ? Math.min(100, (broadcastProgress.processed / broadcastProgress.targeted) * 100)
                            : 100}%`,
                        }}
                      />
                    </div>
                    <div className="broadcast-result">
                      <span>{copy.processed}: {broadcastProgress.processed}</span>
                      <span>{copy.delivered}: {broadcastProgress.sent}</span>
                      <span data-failed={broadcastProgress.failed > 0}>{copy.failed}: {broadcastProgress.failed}</span>
                    </div>
                  </div>
                )}

                <button
                  className="admin-cta"
                  type="submit"
                  disabled={
                    broadcastSending ||
                    broadcastLoading ||
                    !broadcastConfirmed ||
                    !broadcastTitle.trim() ||
                    !broadcastMessage.trim() ||
                    (broadcastCounts?.[broadcastAudience] ?? 0) === 0
                  }
                >
                  {broadcastSending ? copy.sendingBroadcast : `${copy.sendBroadcast} (${broadcastCounts?.[broadcastAudience] ?? 0})`}
                </button>
              </form>

              <aside className="outreach-aside">
                <TelegramPreview
                  lang={lang}
                  title={broadcastTitle}
                  message={broadcastMessage}
                  emptyTitle={copy.messageTitle}
                  emptyMessage={copy.messageBody}
                />
              </aside>
            </div>

            {broadcastResult && (
              <div className="broadcast-result" role="status">
                <b>{copy.targeted}: {broadcastResult.targeted}</b>
                <span>{copy.delivered}: {broadcastResult.sent}</span>
                <span data-failed={broadcastResult.failed > 0}>{copy.failed}: {broadcastResult.failed}</span>
              </div>
            )}
          </section>
        )}

        {section === 'overview' && (
          <>
            <section className="ov-hero" aria-label={am ? 'የዛሬ ሁኔታ' : 'Today at a glance'}>
              <div className="ov-hero-text">
                <span className="ov-hero-eyebrow">
                  {am ? 'የሰራተኞች ኮንሶል' : 'Staff Console'}
                  {adminProfile ? ` · ${adminProfile.username}` : ''}
                </span>
                <h2 className="ov-hero-title">
                  {queue.length === 0 ? (
                    <>
                      {am ? 'ሰልፉ ባዶ ነው።' : 'The queue is clear.'}
                      <em>{am ? 'ጥሩ ስራ።' : 'Nice work.'}</em>
                    </>
                  ) : (
                    <>
                      {am
                        ? `${queue.length} ኑዛዜ${queue.length === 1 ? '' : 'ዎች'}`
                        : `${queue.length} confession${queue.length === 1 ? '' : 's'}`}
                      <em>
                        {am
                          ? queue.length === 1 ? 'ግምገማ እየጠበቀ ነው።' : 'ግምገማ እየጠበቁ ነው።'
                          : 'waiting for review.'}
                      </em>
                    </>
                  )}
                </h2>
                {queue.length > 0 && (
                  <p className="ov-hero-sub" data-stale={oldestStale}>
                    {copy.slaLine(oldestWaitLabel)}
                  </p>
                )}
              </div>
              <div className="ov-hero-actions">
                <button type="button" className="ov-hero-cta" onClick={() => setSection('queue')}>
                  {copy.openQueue} ({queue.length})
                </button>
                <button type="button" className="ov-hero-ghost" onClick={() => setSection('reports')}>
                  {copy.openReports} ({openReports.length})
                </button>
              </div>
            </section>

            <div className="admin-section-search ov-search-wrap">
              <AdminSearchField
                value={overviewSearch}
                onChange={setOverviewSearch}
                placeholder={copy.overviewSearchPlaceholder}
                clearLabel={copy.clearSearch}
              />
              {overviewNeedle && (
                <div className="ov-search-results">
                  <div className="ov-search-meta">{copy.overviewSearchResults(overviewQuickMatches.length)}</div>
                  {overviewQuickMatches.length > 0 && (
                    <div className="admin-list">
                      {overviewQuickMatches.map((match) => (
                        <button
                          type="button"
                          key={match.id}
                          className="admin-list-row"
                          onClick={() => {
                            if (match.targetSection === 'queue') setSearch(overviewSearch);
                            if (match.targetSection === 'reports') setReportsSearch(overviewSearch);
                            if (match.targetSection === 'history') setHistorySearch(overviewSearch);
                            setSection(match.targetSection);
                          }}
                        >
                          <span className="num-badge">{match.badge}</span>
                          <span className="admin-list-text">{match.text}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="admin-stats">
              <button type="button" className="admin-stat admin-stat-btn" onClick={() => setSection('queue')}>
                <b>{queue.length}</b>
                <span>{copy.pending}</span>
              </button>
              <button type="button" className="admin-stat admin-stat-btn" onClick={() => setSection('history')}>
                <b>{summary?.published ?? 0}</b>
                <span>{copy.published}</span>
              </button>
              <button
                type="button"
                className="admin-stat admin-stat-btn"
                data-warn={openReports.length > 0}
                onClick={() => setSection('reports')}
              >
                <b>{openReports.length}</b>
                <span>{copy.reports}</span>
              </button>
              <div className="admin-stat">
                <b>{summary?.submissions24h ?? 0}</b>
                <span>{copy.last24h}</span>
              </div>
              {canManageUsers && (
                <div className="admin-stat">
                  <b>{communityStats?.realCount ?? 0}</b>
                  <span>{am ? 'ጠቅላላ የቦት ተጠቃሚዎች' : 'Total bot users'}</span>
                </div>
              )}
            </div>

            {canManageUsers && (
              <section className="admin-card community-members-card">
                <div className="admin-card-head">
                  <div>
                    <h2>{am ? 'የቦት አባላት ቁጥር' : 'Bot member count'}</h2>
                    <span>{am ? 'አስተዳዳሪው እውነተኛውን ቁጥር ያያል፤ ተጠቃሚዎች በፊድ የተስተካከለውን የቦት ተጠቃሚ ቁጥር ያያሉ።' : 'Admins see the real bot user count; users see the public bot-member number in the feed.'}</span>
                  </div>
                  <span className="community-members-status" data-visible={communityStats?.enabled ?? false}>
                    {communityStats?.enabled
                      ? (am ? 'በፊድ ይታያል' : 'Visible in feed')
                      : (am ? 'በፊድ ተደብቋል' : 'Hidden in feed')}
                  </span>
                </div>
                <div className="community-members-controls">
                  <div className="community-members-real">
                    <span>{am ? 'እውነተኛ የቦት ተጠቃሚዎች' : 'Real bot users'}</span>
                    <strong>{(communityStats?.realCount ?? 0).toLocaleString()}</strong>
                  </div>
                  <div className="community-members-editor">
                    <label className="field">
                      <span>{am ? 'ተጠቃሚዎች የሚያዩት ቁጥር' : 'Public display number'}</span>
                      <input
                        className="field-input"
                        type="number"
                        min={0}
                        max={999999999}
                        step={1}
                        value={communityCountDraft}
                        onChange={(event) => setCommunityCountDraft(event.target.value)}
                      />
                    </label>
                    <div className="community-members-actions">
                      <button
                        type="button"
                        className="pill-btn"
                        disabled={communityStatsSaving || communityStats === null}
                        onClick={() => void saveCommunityStats(communityStats?.enabled ?? false)}
                      >
                        {communityStatsSaving ? (am ? 'በመቀመጥ ላይ…' : 'Saving…') : (am ? 'ቁጥር አስቀምጥ' : 'Save number')}
                      </button>
                      <button
                        type="button"
                        className="pill-btn community-members-toggle"
                        disabled={communityStatsSaving || communityStats === null}
                        onClick={() => void saveCommunityStats(!(communityStats?.enabled ?? false))}
                      >
                        {communityStats?.enabled
                          ? (am ? 'በፊድ ደብቅ' : 'Hide in feed')
                          : (am ? 'በፊድ አሳይ' : 'Show in feed')}
                      </button>
                    </div>
                  </div>
                </div>
                {communityStatsError && <p className="community-members-error" role="alert">{communityStatsError}</p>}
              </section>
            )}

            {canManageUsers && homeHero && (
              <section className="admin-card home-hero-admin-card">
                <div className="admin-card-head">
                  <div>
                    <h2>{am ? 'የመነሻ ክፍል አስተዳደር' : 'Home hero management'}</h2>
                    <span>{am ? 'በሚኒ አፑ የሚታይ ክፍል ጽሑፍ እና አቅርቦት ያስተካክሉ።' : 'Manage the hero copy and stats shown in the Mini App.'}</span>
                  </div>
                </div>
                <div className="home-hero-admin-grid">
                  {(['eyebrow', 'headline', 'emphasis', 'body', 'cta', 'assure'] as const).map((field) => (
                    <label className="field" key={field}>
                      <span>{field}</span>
                      {field === 'body' || field === 'assure' ? (
                        <textarea
                          className="field-input"
                          value={homeHero.en[field]}
                          onChange={(event) => setHomeHero((current) => current ? { ...current, en: { ...current.en, [field]: event.target.value } } : current)}
                        />
                      ) : (
                        <input
                          className="field-input"
                          value={homeHero.en[field]}
                          onChange={(event) => setHomeHero((current) => current ? { ...current, en: { ...current.en, [field]: event.target.value } } : current)}
                        />
                      )}
                    </label>
                  ))}
                </div>
                <div className="home-hero-font-controls">
                  <label className="field">
                    <span>{am ? 'የርዕስ ፊደል' : 'Hero font'}</span>
                    <select
                      className="field-input"
                      value={homeHero.fontFamily ?? 'fraunces'}
                      onChange={(event) => setHomeHero((current) => current ? { ...current, fontFamily: event.target.value as HomeHeroConfig['fontFamily'] } : current)}
                    >
                      <option value="fraunces">Fraunces Editorial</option>
                      <option value="jakarta">Plus Jakarta Sans</option>
                      <option value="georgia">Georgia Serif</option>
                      <option value="system">System Sans</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>{am ? 'የርዕስ መጠን' : 'Hero headline size'}</span>
                    <select
                      className="field-input"
                      value={homeHero.fontSize ?? 'large'}
                      onChange={(event) => setHomeHero((current) => current ? { ...current, fontSize: event.target.value as HomeHeroConfig['fontSize'] } : current)}
                    >
                      <option value="small">{am ? 'ትንሽ' : 'Small'}</option>
                      <option value="medium">{am ? 'መካከለኛ' : 'Medium'}</option>
                      <option value="large">{am ? 'ትልቅ' : 'Large'}</option>
                    </select>
                  </label>
                </div>
                <label className="home-hero-admin-toggle">
                  <input
                    type="checkbox"
                    checked={homeHero.showStats}
                    onChange={(event) => setHomeHero((current) => current ? { ...current, showStats: event.target.checked } : current)}
                  />
                  <span>{am ? 'የስታትስቲክስ ካርዶች አሳይ' : 'Show stats cards'}</span>
                </label>
                <div className="home-hero-total-users">
                  <div className="home-hero-total-users-head">
                    <div>
                      <strong>{am ? 'ጠቅላላ የቦት ተጠቃሚዎች' : 'Total bot users'}</strong>
                      <span>{am ? 'በቦት ውስጥ እውነተኛ ተጠቃሚዎች' : 'Real users in the bot'}</span>
                    </div>
                    <b>{(communityStats?.realCount ?? 0).toLocaleString()}</b>
                  </div>
                  <label className="field">
                    <span>{am ? 'በሚኒ አፕ የሚታይ ቁጥር' : 'Public number shown in Mini App'}</span>
                    <input
                      className="field-input"
                      type="number"
                      min={0}
                      max={999999999}
                      step={1}
                      value={communityCountDraft}
                      onChange={(event) => setCommunityCountDraft(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>{am ? 'በየሰዓት የሚጨምር ተጠቃሚዎች (0–8)' : 'Hourly growth (0–8 users)'}</span>
                    <select className="field-input" value={hourlyIncreaseDraft} onChange={(event) => setHourlyIncreaseDraft(Number(event.target.value))}>
                      {Array.from({ length: 9 }, (_, value) => <option key={value} value={value}>{value}</option>)}
                    </select>
                  </label>
                  <div className="home-hero-total-users-actions">
                    <button
                      type="button"
                      className="pill-btn"
                      disabled={communityStatsSaving || communityStats === null}
                      onClick={() => void saveCommunityStats(communityStats?.enabled ?? false)}
                    >
                      {communityStatsSaving ? (am ? 'በመቀመጥ ላይ…' : 'Saving…') : (am ? 'ቁጥር አስቀምጥ' : 'Save number')}
                    </button>
                    <button
                      type="button"
                      className="pill-btn"
                      disabled={communityStatsSaving || communityStats === null}
                      onClick={() => void saveCommunityStats(!(communityStats?.enabled ?? false))}
                    >
                      {communityStats?.enabled
                        ? (am ? 'ከመነሻ ደብቅ' : 'Hide from home')
                        : (am ? 'በመነሻ አሳይ' : 'Show on home')}
                    </button>
                  </div>
                </div>
                <button type="button" className="pill-btn" disabled={homeHeroSaving} onClick={() => void saveHomeHero()}>
                  {homeHeroSaving ? (am ? 'በመቀመጥ ላይ…' : 'Saving…') : (am ? 'የመነሻ ክፍል አስቀምጥ' : 'Save home section')}
                </button>
                {homeHeroError && <p className="community-members-error" role="alert">{homeHeroError}</p>}
              </section>
            )}

            <div className="admin-health-strip">
              <div>
                <span>{copy.approvalRate}</span>
                <b>{approvalRate}%</b>
              </div>
              <div>
                <span>{copy.oldestWaiting}</span>
                <b>{oldestWaitLabel}</b>
              </div>
              <div>
                <span>{copy.slaTarget}</span>
                <b>{copy.slaTargetValue}</b>
              </div>
            </div>

            <section className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>{copy.weekTitle}</h2>
                  <span>{copy.weekSub}</span>
                </div>
                <span className="admin-card-value">{weekTotal}</span>
              </div>
              <div className="admin-chart">
                {weekData.map((d, idx) => (
                  <button
                    type="button"
                    key={d.day}
                    className="admin-bar-col"
                    aria-pressed={selectedDay === idx}
                    onClick={() => setSelectedDay(idx)}
                  >
                    <span className="admin-bar-num">{d.value}</span>
                    <div className="admin-bar-track">
                      <div className="admin-bar" style={{ height: `${Math.round((d.value / weekMax) * 100)}%` }} />
                    </div>
                    <span>{am ? d.dayAm : d.day}</span>
                  </button>
                ))}
              </div>
              <p className="admin-day-readout">
                {am
                  ? `${activeDay.dayAm}: ${activeDay.value} ጠቅላላ · ${activeDay.approved} የጸደቀ · ${activeDay.rejected} ውድቅ`
                  : `${activeDay.day}: ${activeDay.value} total · ${activeDay.approved} published · ${activeDay.rejected} rejected`}
              </p>
            </section>

            <section className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>{copy.topicTitle}</h2>
                  <span>{copy.topicSub}</span>
                </div>
                <span className="admin-card-value">{summary?.confessions ?? 0}</span>
              </div>
              {visibleTopicMix.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--tg-hint)' }}>{copy.noConfessionsYet}</div>
              ) : (
                <div className="admin-cat-mix">
                  {visibleTopicMix.map((entry) => (
                    <button
                      type="button"
                      key={entry.slug}
                      className="admin-cat-row"
                      data-cat={entry.slug}
                      onClick={() => {
                        setCatFilter(entry.slug);
                        setSection('queue');
                      }}
                    >
                      <span className="admin-cat-name">{am ? entry.nameAm : entry.nameEn}</span>
                      <span className="admin-cat-bar">
                        <i style={{ width: `${Math.round((entry.count / topicMax) * 100)}%` }} />
                      </span>
                      <b className="admin-cat-count">{entry.count}</b>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>{copy.attention}</h2>
                  <span>{notifications.length > 0 ? copy.unreadAlerts(unreadCount) : copy.attentionEmpty}</span>
                </div>
              </div>
              {visibleNotifications.length > 0 && (
                <div className="admin-list">
                  {visibleNotifications.map((n) => (
                    <button type="button" key={n.id} className="admin-list-row" onClick={() => openNotification(n)}>
                      <span className="attn-icon" data-kind={n.kind}>
                        <KindIcon kind={n.kind} />
                      </span>
                      <span className="admin-list-text">{n.body}</span>
                      <span className="admin-list-meta">{relTime(n.at, am)}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {section === 'queue' && (
          <>
            <div className="admin-stats admin-stats-3">
              <div className="admin-stat">
                <b>{queue.length}</b>
                <span>{copy.pending}</span>
              </div>
              <div className="admin-stat">
                <b>{summary?.published ?? 0}</b>
                <span>{copy.published}</span>
              </div>
              <div className="admin-stat" data-warn={reportedQueue.length > 0}>
                <b>{reportedQueue.length}</b>
                <span>{copy.reported}</span>
              </div>
            </div>

            <p className="admin-sla" data-stale={oldestStale}>
              {copy.slaLine(oldestWaitLabel)}
            </p>
            {autoPublish !== null && (
              <p className="admin-autopost-line" data-on={autoPublish}>
                <span>{autoPostLine(autoPublish, lang)}</span>
                {canOpenSection('autopost') && (
                  <button type="button" className="admin-autopost-change" onClick={() => setSection('autopost')}>
                    {copy.changeAutoPost}
                  </button>
                )}
              </p>
            )}

            <div className="admin-seg" role="tablist">
              {(['queue', 'reported'] as QueueFilter[]).map((key) => (
                <button
                  type="button"
                  key={key}
                  role="tab"
                  aria-selected={queueFilter === key}
                  className="admin-seg-btn"
                  onClick={() => {
                    setQueueFilter(key);
                    setSelectedIds([]);
                  }}
                >
                  <span>{key === 'queue' ? copy.sections.queue : copy.reported}</span>
                  <span className="admin-seg-count">{key === 'queue' ? queue.length : reportedQueue.length}</span>
                </button>
              ))}
            </div>

            <div className="mod-toolbar">
              <AdminSearchField
                id="queue-search"
                value={search}
                onChange={setSearch}
                placeholder={copy.search}
                clearLabel={copy.clearSearch}
              />
              <div className="mod-filters">
                <select aria-label={copy.allTopics} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                  <option value="all">{copy.allTopics}</option>
                  {categories.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {am ? c.nameAm : c.nameEn}
                    </option>
                  ))}
                </select>
                <div className="mod-sort">
                  <button type="button" aria-pressed={sortBy === 'oldest'} onClick={() => setSortBy('oldest')}>
                    {copy.oldest}
                  </button>
                  <button type="button" aria-pressed={sortBy === 'reported'} onClick={() => setSortBy('reported')}>
                    {copy.reported}
                  </button>
                </div>
                <button
                  type="button"
                  className="mod-selectall"
                  disabled={visibleQueue.length === 0}
                  onClick={() => {
                    if (visibleQueue.length > 0 && visibleQueue.every((item) => selectedIds.includes(item.id))) setSelectedIds([]);
                    else setSelectedIds(visibleQueue.map((i) => i.id));
                  }}
                >
                  {copy.selectAll}
                </button>
              </div>
            </div>

            {selectedItems.length > 0 && (
              <div className="mod-bulk">
                <span>{copy.selectedCount(selectedItems.length)}</span>
                <button
                  type="button"
                  className="mod-btn mod-btn-reject"
                  style={{ minHeight: 34 }}
                  onClick={() => setRejectTarget(selectedItems)}
                >
                  {copy.reject} ({selectedItems.length})
                </button>
                <button
                  type="button"
                  className="mod-btn mod-btn-approve"
                  style={{ minHeight: 34 }}
                  onClick={() => void decideMany(selectedItems, 'publish')}
                >
                  {copy.approve} ({selectedItems.length})
                </button>
              </div>
            )}

            {visibleQueue.length === 0 ? (
              <div className="admin-empty">
                <strong>{copy.queueEmptyTitle}</strong>
                {copy.queueEmptyBody}
              </div>
            ) : (
              visibleQueue.map((item) => {
                const persona = personaFor(item.id);
                const checked = selectedIds.includes(item.id);
                const stale = Date.now() - new Date(item.createdAt).getTime() >= 60 * 60 * 1000;
                return (
                  <article
                    key={item.id}
                    className="mod-card"
                    data-flagged={(item.openReports ?? 0) > 0}
                    data-selected={checked}
                    data-focused={focusId === item.id}
                    onClick={() => setFocusId(item.id)}
                  >
                    <div className="mod-card-top">
                      <input
                        type="checkbox"
                        className="mod-check"
                        aria-label={copy.selectItem(persona.name)}
                        checked={checked}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id],
                          )
                        }
                      />
                      <span className="mod-avatar" style={{ background: persona.color }} aria-hidden="true">
                        {persona.initials}
                      </span>
                      <div className="mod-author-meta">
                        <span className="mod-author-name">{persona.name}</span>
                        <span className="mod-author-sub">
                          <span data-stale={stale}>{relTime(item.createdAt, am)}</span> · {item.language.toUpperCase()}
                        </span>
                      </div>
                      <span className="mod-tags">
                        <span className="mod-status" data-status={item.status}>
                          {statusLabel(item.status, am)}
                        </span>
                        <span className="mod-topic-pill" data-cat={item.category?.slug ?? 'other'}>
                          {am ? item.category?.nameAm ?? 'ሌላ' : item.category?.nameEn ?? 'Other'}
                        </span>
                      </span>
                    </div>

                    <p className="mod-text mod-text-full">{item.content}</p>

                    {item.media && <Attachment id={item.id} media={item.media} token={token} lang={lang} />}

                    <PostFacts
                      item={item}
                      lang={lang}
                      senderTools={canManageUsers && item.author?.identity ? senderTools(item.author.identity, 'card') : undefined}
                    />

                    {(item.openReports ?? 0) > 0 && (
                      <div className="mod-flags">
                        <span className="mod-flag mod-flag-warn">{copy.reportFlag(item.openReports ?? 0)}</span>
                      </div>
                    )}

                    <div className="mod-actions">
                      <button
                        type="button"
                        className="mod-btn mod-btn-review"
                        onClick={() => setReviewTarget(item)}
                      >
                        {copy.reviewButton}
                      </button>
                      <button
                        type="button"
                        className="mod-btn mod-btn-reject"
                        disabled={busyId === item.id}
                        onClick={() => setRejectTarget([item])}
                      >
                        {copy.reject}
                      </button>
                      <button
                        type="button"
                        className="mod-btn mod-btn-approve"
                        disabled={busyId === item.id}
                        onClick={() => void decideMany([item], 'publish')}
                      >
                        ✓ {copy.approve}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </>
        )}

        {section === 'reports' && (
          <>
            <div className="admin-seg" role="tablist">
              {(['open', 'resolved'] as ReportsFilter[]).map((key) => (
                <button
                  type="button"
                  key={key}
                  role="tab"
                  aria-selected={reportsFilter === key}
                  className="admin-seg-btn"
                  onClick={() => setReportsFilter(key)}
                >
                  <span>{statusLabel(key === 'open' ? 'open' : 'resolved', am)}</span>
                  <span className="admin-seg-count">{key === 'open' ? openReports.length : resolvedReports.length}</span>
                </button>
              ))}
            </div>

            <section className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>{copy.reportsTitle}</h2>
                  <span>{copy.reportsSub}</span>
                </div>
                <span className="admin-card-value">{visibleReports.length}</span>
              </div>

              <div className="admin-section-search">
                <AdminSearchField
                  value={reportsSearch}
                  onChange={setReportsSearch}
                  placeholder={copy.reportsSearchPlaceholder}
                  clearLabel={copy.clearSearch}
                />
              </div>

              {visibleReports.length === 0 ? (
                <div className="admin-empty">
                  <strong>{reportsSearch.trim() ? copy.reportsNoMatch : reportsFilter === 'open' ? copy.noOpenReports : copy.noResolvedReports}</strong>
                  {reportsSearch.trim() ? copy.reportsSearchPlaceholder : copy.reportsEmptyBody}
                </div>
              ) : (
                visibleReports.map((report) => (
                  <div className="report-row" key={report.id}>
                    <div className="report-top">
                      {report.confession?.confessionNumber ? (
                        <span className="num-badge">{padNum(report.confession.confessionNumber)}</span>
                      ) : null}
                      <span className="report-reason" data-reason={report.reason}>{reasonLabel(report.reason, am)}</span>
                      <span className="report-time">{relTime(report.createdAt, am)}</span>
                    </div>
                    {report.confession?.content && <p className="report-text">{report.confession.content}</p>}
                    {report.details && (
                      <div className="report-meta">
                        {copy.detailsLabel}
                        {am ? '፦ ' : ': '}
                        {report.details}
                      </div>
                    )}
                    <div className="report-meta">
                      {am ? report.confession?.category?.nameAm ?? 'ሌላ' : report.confession?.category?.nameEn ?? 'Other'} ·{' '}
                      {statusLabel(report.status, am)}
                    </div>
                    {reportsFilter === 'open' && (
                      <div className="mod-actions">
                        <button
                          type="button"
                          className="mod-btn mod-btn-reject"
                          disabled={busyId === report.id}
                          onClick={() => void resolveReport(report.id, 'dismiss')}
                        >
                          {copy.dismiss}
                        </button>
                        <button
                          type="button"
                          className="mod-btn mod-btn-danger"
                          disabled={busyId === report.id}
                          onClick={() => {
                            if (window.confirm(copy.confirmDeleteConfession(padNum(report.confession?.confessionNumber ?? null)))) {
                              void resolveReport(report.id, 'remove');
                            }
                          }}
                        >
                          {copy.remove}
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </section>
          </>
        )}

        {section === 'autopost' && canManageUsers && (
          <section className="admin-card">
            <div className="admin-card-head">
              <div>
                <h2>{copy.sections.autopost}</h2>
                <span>{copy.sectionSubs.autopost}</span>
              </div>
            </div>
            <AutoPostSection
              lang={lang}
              autoPublish={autoPublish}
              saving={autoPublishSaving}
              error={autoPublishError}
              recentItems={[
                ...queue.map((item) => ({
                  id: item.id,
                  number: item.confessionNumber ?? null,
                  content: item.content,
                  status: statusLabel(item.status, am),
                  category: am ? item.category?.nameAm : item.category?.nameEn,
                  createdAt: item.createdAt,
                })),
                ...history.map((item) => ({
                  id: item.id,
                  number: item.confessionNumber ?? null,
                  content: item.content,
                  status: statusLabel(item.status, am),
                  category: am ? item.category?.nameAm : item.category?.nameEn,
                  createdAt: item.updatedAt,
                })),
              ]}
              onChange={(next) => void changeAutoPublish(next)}
            />
          </section>
        )}

        {section === 'cleanup' && canManageUsers && token && (
          <CleanupSection token={token} lang={lang} onUnauthorized={signOut} />
        )}

        {section === 'replies' && canManageUsers && token && (
          <section className="admin-card">
            <div className="admin-card-head">
              <div>
                <h2>{copy.sections.replies}</h2>
                <span>{copy.sectionSubs.replies}</span>
              </div>
            </div>
            <RepliesSection
              token={token}
              lang={lang}
              initialWriter={linkWriter}
              refreshKey={sectionRefresh}
              onUnauthorized={signOut}
              onToast={showToast}
              onError={setError}
            />
          </section>
        )}

        {section === 'history' && (
          <section className="admin-card">
            <div className="admin-card-head">
              <div>
                <h2>{copy.historyTitle}</h2>
                <span>{copy.historySub}</span>
              </div>
              <span className="admin-card-value">{visibleHistory.length}</span>
            </div>
            <div className="mod-toolbar admin-history-toolbar">
              <AdminSearchField
                value={historySearch}
                onChange={setHistorySearch}
                placeholder={copy.historySearchPlaceholder}
                clearLabel={copy.clearSearch}
              />
              <select
                className="field-input admin-history-status"
                aria-label={copy.historyAllStatuses}
                value={historyStatus}
                onChange={(e) => setHistoryStatus(e.target.value as 'all' | 'published' | 'rejected' | 'removed')}
              >
                <option value="all">{copy.historyAllStatuses}</option>
                <option value="published">{statusLabel('published', am)}</option>
                <option value="rejected">{statusLabel('rejected', am)}</option>
                <option value="removed">{statusLabel('removed', am)}</option>
              </select>
            </div>
            {visibleHistory.length === 0 ? (
              <div className="admin-empty">
                <strong>{historySearch.trim() || historyStatus !== 'all' ? copy.historyNoMatch : copy.historyEmptyTitle}</strong>
                {historySearch.trim() || historyStatus !== 'all' ? copy.historySearchPlaceholder : copy.historyEmptyBody}
              </div>
            ) : (
              visibleHistory.map((item) => (
                <article className="mod-decided" key={item.id}>
                  <div className="mod-decided-head">
                    <span className={`mod-outcome ${item.status === 'published' ? 'mod-outcome-approved' : 'mod-outcome-rejected'}`}>
                      {statusLabel(item.status, am)}
                    </span>
                    {item.confessionNumber ? <span className="num-badge">{padNum(item.confessionNumber)}</span> : null}
                    <span style={{ fontSize: 12, color: 'var(--tg-hint)' }}>
                      {am ? item.category?.nameAm ?? 'ሌላ' : item.category?.nameEn ?? 'Other'}
                    </span>
                    <span className="report-time">{relTime(item.updatedAt, am)}</span>
                  </div>
                  {item.content.trim() && <p className="report-text">{item.content}</p>}
                  {item.media && token && <Attachment id={item.id} media={item.media} token={token} lang={lang} />}
                  {canManageUsers && item.status === 'published' && (
                    <div className="history-reaction-control">
                      <strong>{am ? 'የምላሽ ቁጥር ቅንብር' : 'Reaction count'}</strong>
                      <select
                        className="field-input"
                        value={reactionBoostKind}
                        onChange={(event) => setReactionBoostKind(event.target.value)}
                        aria-label={am ? 'የምላሽ ዓይነት' : 'Reaction type'}
                      >
                        <option value="like">Like</option>
                        <option value="love">Love</option>
                        <option value="dislike">Dislike</option>
                        <option value="haha">Haha</option>
                        <option value="sad">Sad</option>
                        <option value="cry">Cry</option>
                        <option value="vomit">Vomit</option>
                        <option value="middle">Middle finger</option>
                        <option value="angry">Angry</option>
                        <option value="wow">Wow</option>
                        <option value="clap">Clap</option>
                        <option value="fire">Fire</option>
                      </select>
                      <input
                        className="field-input"
                        type="number"
                        min={0}
                        max={999999}
                        step={1}
                        value={reactionBoostCount[item.id] ?? '0'}
                        onChange={(event) => setReactionBoostCount((current) => ({ ...current, [item.id]: event.target.value }))}
                        aria-label={am ? 'የምላሽ ቁጥር' : 'Reaction amount'}
                      />
                      <button
                        type="button"
                        className="pill-btn"
                        disabled={reactionBoostSaving === item.id}
                        onClick={() => void saveReactionBoost(item.id)}
                      >
                        {reactionBoostSaving === item.id ? (am ? 'በመቀመጥ ላይ…' : 'Saving…') : (am ? 'አስቀምጥ' : 'Set count')}
                      </button>
                    </div>
                  )}
                  {(item.rejectionReason || item.moderatorNote) && (
                    <div className="report-meta">
                      {copy.noteShort}
                      {am ? '፦ ' : ': '}
                      {item.rejectionReason || item.moderatorNote}
                    </div>
                  )}
                  {canManageUsers && token && (item.status === 'published' || openRepliesId === item.id) && (
                    <div className="history-actions">
                      <button
                        type="button"
                        className="pill-btn"
                        aria-expanded={openRepliesId === item.id}
                        aria-controls={openRepliesId === item.id ? `history-replies-${item.id}` : undefined}
                        onClick={() => setOpenRepliesId((open) => (open === item.id ? null : item.id))}
                      >
                        <ChatIcon />
                        <span>
                          {openRepliesId === item.id ? copy.historyHideReplies : copy.historyReplies(item._count?.comments ?? 0)}
                        </span>
                      </button>
                      {item.status === 'published' && (
                        <button
                          type="button"
                          className="mod-btn mod-btn-reject"
                          disabled={deletingId === item.id}
                          onClick={() => void removeConfession(item)}
                        >
                          {copy.deleteConfession}
                        </button>
                      )}
                    </div>
                  )}
                  {canManageUsers && token && openRepliesId === item.id && (
                    <ConfessionReplies
                      id={`history-replies-${item.id}`}
                      confessionId={item.id}
                      token={token}
                      lang={lang}
                      onUnauthorized={signOut}
                      onToast={showToast}
                      onError={setError}
                    />
                  )}
                </article>
              ))
            )}
          </section>
        )}
      </main>
      </div>

      <nav className="admin-tabbar" aria-label={copy.title}>
        {primaryTabs.map((key) => (
          <button
            type="button"
            key={key}
            className="admin-nav-btn"
            aria-current={section === key ? 'page' : undefined}
            onClick={() => goToSection(key)}
          >
            <SectionIcon name={key} />
            <span className="admin-nav-label">{copy.sections[key]}</span>
            {navCount(key) > 0 && <i>{navCount(key)}</i>}
          </button>
        ))}
        <button
          type="button"
          className="admin-nav-btn"
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          aria-current={!primaryTabs.includes(section) ? 'page' : undefined}
          onClick={() => setMoreOpen((open) => !open)}
        >
          <MoreIcon size={18} />
          <span className="admin-nav-label">{copy.more}</span>
        </button>
      </nav>

      {moreOpen && (
        <div
          className="more-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={copy.more}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMoreOpen(false);
          }}
        >
          <div className="more-card" tabIndex={-1} ref={moreCardRef}>
            <div className="more-account">
              <span className="sidebar-avatar" aria-hidden="true">{initialsOf(adminProfile?.username ?? '?')}</span>
              <span className="sidebar-account-text">
                <strong>{adminProfile?.username ?? copy.staffFallback}</strong>
                <small>{adminProfile ? roleLabel(adminProfile.role, am) : ''}</small>
              </span>
            </div>
            {moreSections.length > 0 && (
              <div className="more-list">
                {moreSections.map((key) => (
                  <button
                    type="button"
                    key={key}
                    className="more-row"
                    aria-current={section === key ? 'page' : undefined}
                    onClick={() => goToSection(key)}
                  >
                    <SectionIcon name={key} />
                    <span>
                      <strong>{copy.sections[key]}</strong>
                      <small>{copy.sectionSubs[key]}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="more-list">
              <button type="button" className="more-row" onClick={() => setLang(am ? 'en' : 'am')}>
                <GlobeIcon size={18} />
                <span>
                  <strong>{copy.language}</strong>
                  <small>{am ? 'አማርኛ → English' : 'English → አማርኛ'}</small>
                </span>
              </button>
              <button type="button" className="more-row" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
                <ThemeIcon theme={theme} />
                <span>
                  <strong>{copy.themeLabel}</strong>
                  <small>{theme === 'light' ? copy.themeLight : copy.themeDark}</small>
                </span>
              </button>
              <button type="button" className="more-row" data-danger="true" onClick={signOut}>
                <LogoutIcon size={18} />
                <span>
                  <strong>{copy.signOut}</strong>
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {reviewTarget && (
        <div
          className="review-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setReviewTarget(null);
              setReviewIntent(null);
            }
          }}
        >
          <section className="review-card">
            <header className="review-head">
              <div>
                <span className="review-eyebrow">{copy.reviewTitle}</span>
                <h2 id="review-title">{personaFor(reviewTarget.id).name} · {copy.anonymousUser}</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setReviewTarget(null);
                  setReviewIntent(null);
                }}
                aria-label={copy.closeReview}
              >
                ×
              </button>
            </header>

            <div className="review-meta">
              <span>{am ? reviewTarget.category?.nameAm ?? 'ሌላ' : reviewTarget.category?.nameEn ?? 'Other'}</span>
              <span>{reviewTarget.language.toUpperCase()}</span>
              <span>{statusLabel(reviewTarget.status, am)}</span>
              <span>{copy.submittedAt}: {fullDateTime(reviewTarget.createdAt, am)}</span>
              {(reviewTarget.openReports ?? 0) > 0 && (
                <span className="review-report-count">{copy.reportCount}: {reviewTarget.openReports}</span>
              )}
            </div>

            {reviewIntent?.id === reviewTarget.id && (
              <p className="review-intent" role="status">
                {reviewIntent.action === 'publish' ? copy.reviewIntentPublish : copy.reviewIntentReject}
              </p>
            )}

            <div className="review-content-wrap">
              <strong>{copy.originalText}</strong>
              <p className="review-content">{reviewTarget.content}</p>
            </div>

            {reviewTarget.media && (
              <Attachment id={reviewTarget.id} media={reviewTarget.media} token={token} lang={lang} size="review" />
            )}

            <PostFacts
              item={reviewTarget}
              lang={lang}
              onSenderBan={canManageUsers && reviewTarget.author ? () => void changeSenderBan(reviewTarget) : undefined}
              senderBanBusy={senderBanBusy}
              senderTools={canManageUsers && reviewTarget.author?.identity ? senderTools(reviewTarget.author.identity, 'review') : undefined}
            />

            <div className="review-actions">
              <button
                type="button"
                className="mod-btn mod-btn-reject"
                disabled={busyId === reviewTarget.id}
                onClick={() => {
                  setRejectNote('');
                  setRejectTarget([reviewTarget]);
                  setReviewTarget(null);
                  setReviewIntent(null);
                }}
              >
                {copy.reject}
              </button>
              <button
                type="button"
                className="mod-btn mod-btn-approve"
                disabled={busyId === reviewTarget.id}
                onClick={() => {
                  const item = reviewTarget;
                  setReviewTarget(null);
                  setReviewIntent(null);
                  void decideMany([item], 'publish');
                }}
              >
                ✓ {copy.approve}
              </button>
            </div>
          </section>
        </div>
      )}

      {rejectTarget && (
        <div className="reject-sheet" role="dialog" aria-modal="true" aria-label={copy.reasonTitle}>
          <div className="reject-card">
            <div className="reject-head">
              <strong>{copy.reasonTitle}</strong>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setRejectTarget(null);
                  setRejectNote('');
                }}
                aria-label={copy.cancel}
              >
                ×
              </button>
            </div>
            <p className="reject-ref">
              {rejectTarget.length === 1
                ? copy.rejectRefOne(personaFor(rejectTarget[0]!.id).name)
                : copy.rejectRefMany(rejectTarget.length)}
            </p>
            <label className="reject-note-field">
              <span>{copy.noteLabel}</span>
              <textarea
                rows={2}
                maxLength={500}
                value={rejectNote}
                placeholder={copy.notePlaceholder}
                onChange={(e) => setRejectNote(e.target.value)}
              />
            </label>
            <div className="reject-options">
              {REJECT_REASONS.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className="reject-option"
                  onClick={() => void decideMany(rejectTarget, 'reject', r.id, rejectNote.trim() || undefined)}
                >
                  <span>{am ? r.am : r.en}</span>
                  <span>›</span>
                </button>
              ))}
            </div>
            {rejectTarget.length === 1 && (
              <button
                type="button"
                className="mod-btn mod-btn-approve"
                onClick={() => void decideMany(rejectTarget, 'revise', undefined, rejectNote.trim() || undefined)}
              >
                {copy.revise}
              </button>
            )}
            <button
              type="button"
              className="reject-cancel"
              onClick={() => {
                setRejectTarget(null);
                setRejectNote('');
              }}
            >
              {copy.cancel}
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
