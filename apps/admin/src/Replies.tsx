import { useCallback, useEffect, useState } from 'react';
import { API, AdminSearchField, KindBadge, LOOKUP_REASONS, padNum, relTime } from './shared';

/* Who wrote a reply. Only Telegram-verified accounts carry a name, @username and ID. */
export interface Commenter {
  id: string;
  /* The anonymous name students see next to the reply. */
  alias: string | null;
  name: string | null;
  username: string | null;
  telegramId: string | null;
  kind: 'telegram' | 'web';
  isBanned: boolean;
}

/* The post a reply was written under. */
export interface ReplyPost {
  id: string;
  number: number | null;
  status: string;
  content: string;
  createdAt: string;
  category: { nameEn: string; nameAm: string } | null;
}

/* The comment a reply answers. An Author comment never carries the confessor's alias. */
export interface ReplyTarget {
  id: string;
  /* The first 140 characters of that comment. */
  excerpt: string;
  alias: string | null;
  asConfessor: boolean;
}

export interface ReplyMedia {
  kind: 'photo' | 'voice';
  mime?: string | null;
  seconds?: number | null;
  url: string;
}

export interface AdminReply {
  id: string;
  content: string;
  status: string;
  createdAt: string;
  commenter: Commenter | null;
  /* Posted under the "Author" name on the writer's own confession. */
  asConfessor?: boolean;
  /* Optional photo or voice attachment on this reply. */
  media?: ReplyMedia | null;
  /* The comment this answers; null for a comment on the post itself. */
  replyTo?: ReplyTarget | null;
  /* Present in the all-replies list; a History card already shows its own post. */
  confession?: ReplyPost;
}

export interface ReplyApiProps {
  token: string;
  lang: 'en' | 'am';
  onUnauthorized: () => void;
  onToast: (message: string) => void;
  onError: (message: string | null) => void;
}

type ReplyFilter = 'published' | 'removed' | 'all';

/* A "Check on Telegram" request for one writer. */
type WriterCheck = { status: 'loading' } | { status: 'done'; note: string | null };

type TelegramLookup =
  | { reachable: true; firstName: string; lastName: string | null; username: string | null }
  | { reachable: false; reason: keyof typeof LOOKUP_REASONS };

const PAGE_SIZE = 25;
/* Longer posts start folded so the reply stays in view. */
const POST_FOLD_AT = 280;

const REPLY_COPY = {
  en: {
    filterLabel: 'Which replies',
    filters: { published: 'Visible', removed: 'Removed', all: 'All' } as Record<ReplyFilter, string>,
    loading: 'Loading replies…',
    emptyTitle: 'No replies here',
    emptyVisible: 'When students reply to confessions, the replies show up here.',
    emptyRemoved: 'No reply has been removed yet.',
    emptyWriter: 'This person has no replies in this view.',
    emptySearch: 'No replies match your search.',
    searchPlaceholder: 'Search reply text, #post, @username or name',
    searchPostRepliesPlaceholder: 'Filter replies in this thread',
    clearSearch: 'Clear search',
    panelEmpty: 'No replies on this confession yet.',
    writerChip: (name: string) => `Replies by ${name}`,
    clearWriter: 'Show everyone',
    postLabel: 'Post',
    replyLabel: 'Reply',
    replyToWriter: (alias: string) => `↳ Reply to @${alias}`,
    replyToAuthor: '↳ Reply to the Author',
    replyToComment: '↳ Reply to a comment',
    postedAsAuthor: 'Posted as Author',
    authorName: 'Author',
    whoLabel: 'Who replied',
    postPublished: 'Published',
    postDeleted: 'Deleted',
    showFullPost: 'Show full post',
    showLess: 'Show less',
    anonName: 'Shown to students as',
    tgUsername: 'Telegram username',
    tgName: 'Telegram name',
    tgId: 'Telegram ID',
    account: 'Account',
    reference: 'Reference',
    none: 'None',
    notKnown: 'Not known yet',
    webAccount: 'Web visitor. Opened outside Telegram, so there is no Telegram account behind it.',
    unknownWriter: 'This account no longer exists.',
    webRef: (id: string) => `Browser #${id.slice(0, 8).toUpperCase()}`,
    telegramUser: (id: string) => `Telegram user ${id}`,
    banned: 'Banned',
    removed: 'Removed',
    checkTelegram: 'Check on Telegram',
    checking: 'Checking…',
    checkedNow: 'Up to date with Telegram.',
    checkAudit: 'Each check is recorded in the audit log.',
    remove: 'Remove reply',
    ban: 'Ban user',
    unban: 'Unban user',
    byWriter: 'All replies by this person',
    confirmRemove: 'Remove this reply? It will no longer show in the app. The record is kept.',
    confirmBan: (name: string) => `Ban ${name}? They will no longer be able to post confessions, reply or react.`,
    confirmUnban: (name: string) => `Lift the ban on ${name}?`,
    removedToast: 'Reply removed',
    bannedToast: 'User banned',
    unbannedToast: 'Ban lifted',
    loadFailed: 'Could not load replies.',
    actionFailed: 'Could not update this reply.',
    checkFailed: 'Could not check this account on Telegram.',
    previous: 'Previous',
    next: 'Next',
  },
  am: {
    filterLabel: 'የትኞቹ ምላሾች',
    filters: { published: 'የሚታዩ', removed: 'የተወገዱ', all: 'ሁሉም' } as Record<ReplyFilter, string>,
    loading: 'ምላሾች በመጫን ላይ…',
    emptyTitle: 'እዚህ ምንም ምላሽ የለም',
    emptyVisible: 'ተማሪዎች ለኑዛዜዎች ምላሽ ሲሰጡ እዚህ ይታያሉ።',
    emptyRemoved: 'እስካሁን የተወገደ ምላሽ የለም።',
    emptyWriter: 'ይህ ሰው በዚህ እይታ ምንም ምላሽ የለውም።',
    emptySearch: 'ከፍለጋዎ ጋር የሚዛመድ ምላሽ የለም።',
    searchPlaceholder: 'ምላሽ፣ #ቁጥር፣ @username ወይም ስም ፈልግ',
    searchPostRepliesPlaceholder: 'በዚህ ክር ውስጥ ምላሾችን ፈልግ',
    clearSearch: 'ፍለጋውን አጽዳ',
    panelEmpty: 'በዚህ ኑዛዜ ላይ እስካሁን ምላሽ የለም።',
    writerChip: (name: string) => `የ${name} ምላሾች`,
    clearWriter: 'ሁሉንም አሳይ',
    postLabel: 'ልጥፍ',
    replyLabel: 'ምላሽ',
    replyToWriter: (alias: string) => `↳ ለ@${alias} የተሰጠ ምላሽ`,
    replyToAuthor: '↳ ለጸሐፊው የተሰጠ ምላሽ',
    replyToComment: '↳ ለአስተያየት የተሰጠ ምላሽ',
    postedAsAuthor: 'በጸሐፊነት የተለጠፈ',
    authorName: 'ጸሐፊ',
    whoLabel: 'ምላሹን የጻፈው',
    postPublished: 'የታተመ',
    postDeleted: 'የተሰረዘ',
    showFullPost: 'ሙሉውን ልጥፍ አሳይ',
    showLess: 'አሳንስ',
    anonName: 'ለተማሪዎች የሚታየው ስም',
    tgUsername: 'የቴሌግራም የተጠቃሚ ስም',
    tgName: 'የቴሌግራም ስም',
    tgId: 'የቴሌግራም መለያ ቁጥር',
    account: 'መለያ',
    reference: 'መለያ ምልክት',
    none: 'የለም',
    notKnown: 'ገና አልታወቀም',
    webAccount: 'የድር ጎብኚ። ከቴሌግራም ውጭ ስለገባ ከጀርባው የቴሌግራም መለያ የለም።',
    unknownWriter: 'ይህ መለያ ከአሁን በኋላ የለም።',
    webRef: (id: string) => `አሳሽ #${id.slice(0, 8).toUpperCase()}`,
    telegramUser: (id: string) => `የቴሌግራም ተጠቃሚ ${id}`,
    banned: 'የታገደ',
    removed: 'ተወግዷል',
    checkTelegram: 'በቴሌግራም አረጋግጥ',
    checking: 'በማረጋገጥ ላይ…',
    checkedNow: 'ከቴሌግራም ጋር ተዘምኗል።',
    checkAudit: 'እያንዳንዱ ማረጋገጫ በኦዲት መዝገብ ይመዘገባል።',
    remove: 'ምላሹን አስወግድ',
    ban: 'ተጠቃሚውን አግድ',
    unban: 'እገዳ አንሳ',
    byWriter: 'የዚህ ሰው ምላሾች በሙሉ',
    confirmRemove: 'ይህ ምላሽ ይወገድ? በመተግበሪያው ላይ ከእንግዲህ አይታይም። መዝገቡ ይቀመጣል።',
    confirmBan: (name: string) => `${name} ይታገድ? ኑዛዜ መላክ፣ ምላሽ መስጠትና ግብረ መልስ መስጠት አይችልም።`,
    confirmUnban: (name: string) => `የ${name} እገዳ ይነሳ?`,
    removedToast: 'ምላሹ ተወግዷል',
    bannedToast: 'ተጠቃሚው ታግዷል',
    unbannedToast: 'እገዳው ተነስቷል',
    loadFailed: 'ምላሾቹን መጫን አልተቻለም።',
    actionFailed: 'ይህን ምላሽ ማዘመን አልተቻለም።',
    checkFailed: 'ይህን መለያ በቴሌግራም ማረጋገጥ አልተቻለም።',
    previous: 'የቀድሞ',
    next: 'ቀጣይ',
  },
};

type ReplyCopy = (typeof REPLY_COPY)['en'];

/* How the admin refers to this writer in confirmations and the writer filter. */
function writerTitle(commenter: Commenter, copy: ReplyCopy): string {
  if (commenter.kind === 'web') return copy.webRef(commenter.id);
  if (commenter.username) return `@${commenter.username}`;
  return commenter.name ?? copy.telegramUser(commenter.telegramId ?? '?');
}

/* Runs one staff request. Returns the body, or null after reporting the problem. 409 counts as done. */
async function staffRequest(
  props: ReplyApiProps,
  path: string,
  init: RequestInit,
  fallback: string,
): Promise<{ ok: true; body: unknown } | null> {
  try {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), Authorization: `Bearer ${props.token}` },
    });
    const body = await res.json().catch(() => null);
    if (res.status === 401) {
      props.onUnauthorized();
      return null;
    }
    if (res.status === 409) return { ok: true, body };
    if (!res.ok) {
      const message = (body as { error?: { message?: string } } | null)?.error?.message;
      props.onError(message ?? fallback);
      return null;
    }
    return { ok: true, body };
  } catch {
    props.onError(fallback);
    return null;
  }
}

/* Remove, ban and "Check on Telegram", shared by the Replies page and a History card's replies. */
function useReplyActions(props: ReplyApiProps, setItems: (update: (prev: AdminReply[]) => AdminReply[]) => void) {
  const copy = REPLY_COPY[props.lang];
  const [busyId, setBusyId] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, WriterCheck>>({});

  /* Every reply by this person on screen shows the same, newest facts. */
  const updateWriter = (writerId: string, change: Partial<Commenter>) =>
    setItems((prev) =>
      prev.map((item) => (item.commenter?.id === writerId ? { ...item, commenter: { ...item.commenter, ...change } } : item)),
    );

  const removeReply = async (reply: AdminReply) => {
    if (!window.confirm(copy.confirmRemove)) return;
    props.onError(null);
    setBusyId(reply.id);
    const done = await staffRequest(props, `/staff/comments/${encodeURIComponent(reply.id)}/remove`, { method: 'POST' }, copy.actionFailed);
    setBusyId(null);
    if (!done) return;
    setItems((prev) => prev.map((item) => (item.id === reply.id ? { ...item, status: 'removed' } : item)));
    props.onToast(copy.removedToast);
  };

  const changeBan = async (reply: AdminReply) => {
    const commenter = reply.commenter;
    if (!commenter) return;
    const banned = !commenter.isBanned;
    const name = writerTitle(commenter, copy);
    if (!window.confirm(banned ? copy.confirmBan(name) : copy.confirmUnban(name))) return;
    props.onError(null);
    setBusyId(reply.id);
    const done = await staffRequest(
      props,
      `/staff/users/${encodeURIComponent(commenter.id)}/ban`,
      { method: 'POST', body: JSON.stringify({ banned }) },
      copy.actionFailed,
    );
    setBusyId(null);
    if (!done) return;
    updateWriter(commenter.id, { isBanned: banned });
    props.onToast(banned ? copy.bannedToast : copy.unbannedToast);
  };

  /* Asks Telegram, through the bot, for the account's current @username and name. The API audit-logs it. */
  const checkTelegram = async (commenter: Commenter) => {
    if (commenter.kind !== 'telegram') return;
    props.onError(null);
    setChecks((prev) => ({ ...prev, [commenter.id]: { status: 'loading' } }));
    const done = await staffRequest(props, `/staff/users/${encodeURIComponent(commenter.id)}/telegram`, { method: 'POST' }, copy.checkFailed);
    const account = done?.body as TelegramLookup | null | undefined;
    if (!account || typeof account.reachable !== 'boolean') {
      setChecks((prev) => ({ ...prev, [commenter.id]: { status: 'done', note: done ? copy.checkFailed : null } }));
      return;
    }
    if (account.reachable) {
      updateWriter(commenter.id, {
        username: account.username,
        name: [account.firstName, account.lastName].filter(Boolean).join(' ').trim() || null,
      });
      setChecks((prev) => ({ ...prev, [commenter.id]: { status: 'done', note: copy.checkedNow } }));
    } else {
      const reason = LOOKUP_REASONS[account.reason] ?? LOOKUP_REASONS.unavailable;
      setChecks((prev) => ({ ...prev, [commenter.id]: { status: 'done', note: reason[props.lang] } }));
    }
  };

  return { busyId, checks, removeReply, changeBan, checkTelegram };
}

/* The post the reply was written under, folded when long. */
function PostBlock({ post, lang }: { post: ReplyPost; lang: 'en' | 'am' }) {
  const copy = REPLY_COPY[lang];
  const am = lang === 'am';
  const [open, setOpen] = useState(false);
  const long = post.content.length > POST_FOLD_AT;
  const deleted = post.status === 'removed';
  return (
    <section className="reply-section reply-post" aria-label={copy.postLabel}>
      <div className="reply-section-head">
        <span className="reply-label">{copy.postLabel}</span>
        {post.number ? <span className="num-badge">{padNum(post.number)}</span> : null}
        {post.category && <span className="reply-post-cat">{am ? post.category.nameAm : post.category.nameEn}</span>}
        <span className="reply-post-state" data-deleted={deleted}>{deleted ? copy.postDeleted : copy.postPublished}</span>
        <span className="report-time">{relTime(post.createdAt, am)}</span>
      </div>
      <p className="reply-post-text" data-folded={long && !open}>{post.content}</p>
      {long && (
        <button type="button" className="reply-more" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? copy.showLess : copy.showFullPost}
        </button>
      )}
    </section>
  );
}

/* Who is really behind an anonymous reply. Admin-only data, laid out one fact per row. */
export function WhoReplied({
  commenter,
  lang,
  check,
  onCheck,
  asConfessor = false,
}: {
  commenter: Commenter | null;
  lang: 'en' | 'am';
  check: WriterCheck | undefined;
  onCheck: () => void;
  /* Posted as Author: students saw "Author" on this comment, not the writer's name. */
  asConfessor?: boolean;
}) {
  const copy = REPLY_COPY[lang];
  const am = lang === 'am';
  if (!commenter) {
    return (
      <section className="reply-section reply-who" aria-label={copy.whoLabel}>
        <div className="reply-section-head">
          <span className="reply-label">{copy.whoLabel}</span>
        </div>
        <p className="reply-who-note">{copy.unknownWriter}</p>
      </section>
    );
  }
  const telegram = commenter.kind === 'telegram';
  return (
    <section className="reply-section reply-who" aria-label={copy.whoLabel}>
      <div className="reply-section-head">
        <span className="reply-label">{copy.whoLabel}</span>
        <KindBadge kind={commenter.kind} am={am} />
        {commenter.isBanned && <span className="managed-user-state" data-banned="true">{copy.banned}</span>}
      </div>
      <dl className="reply-who-grid">
        <dt>{copy.anonName}</dt>
        <dd>
          {asConfessor
            ? copy.authorName
            : commenter.alias ?? <span className="reply-none">{copy.notKnown}</span>}
        </dd>
        {telegram ? (
          <>
            <dt>{copy.tgUsername}</dt>
            <dd>
              {commenter.username ? (
                <a
                  className="reply-tg-handle"
                  href={`https://t.me/${encodeURIComponent(commenter.username)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  @{commenter.username} <span aria-hidden="true">↗</span>
                </a>
              ) : (
                <span className="reply-none">{copy.none}</span>
              )}
            </dd>
            <dt>{copy.tgName}</dt>
            <dd>{commenter.name ?? <span className="reply-none">{copy.notKnown}</span>}</dd>
            <dt>{copy.tgId}</dt>
            <dd className="reply-mono">{commenter.telegramId}</dd>
          </>
        ) : (
          <>
            <dt>{copy.account}</dt>
            <dd>{copy.webAccount}</dd>
            <dt>{copy.reference}</dt>
            <dd className="reply-mono">{copy.webRef(commenter.id)}</dd>
          </>
        )}
      </dl>
      {telegram && (
        <div className="reply-who-check">
          <button type="button" className="pill-btn" disabled={check?.status === 'loading'} onClick={onCheck}>
            {check?.status === 'loading' ? copy.checking : copy.checkTelegram}
          </button>
          <small role="status">{check?.status === 'done' && check.note ? check.note : copy.checkAudit}</small>
        </div>
      )}
    </section>
  );
}

/* Which comment a reply answers, with the start of that comment, so the reply reads in context. */
export function ReplyContext({ replyTo, lang }: { replyTo: ReplyTarget; lang: 'en' | 'am' }) {
  const copy = REPLY_COPY[lang];
  const label = replyTo.asConfessor
    ? copy.replyToAuthor
    : replyTo.alias
      ? copy.replyToWriter(replyTo.alias)
      : copy.replyToComment;
  // The excerpt stops at 140 characters; mark the cut so it does not read as the whole comment.
  const cut = Array.from(replyTo.excerpt).length >= 140;
  return (
    <div className="reply-context">
      <span className="reply-context-label">{label}</span>
      <p className="reply-context-quote">
        {replyTo.excerpt}
        {cut && '…'}
      </p>
    </div>
  );
}

/* Marks a comment the confessor posted under the "Author" name on their own confession. */
export function AuthorBadge({ lang }: { lang: 'en' | 'am' }) {
  return <span className="reply-author-badge">{REPLY_COPY[lang].postedAsAuthor}</span>;
}

function ReplyCard({
  reply,
  lang,
  busy,
  check,
  onRemove,
  onBan,
  onCheck,
  onShowWriter,
}: {
  reply: AdminReply;
  lang: 'en' | 'am';
  busy: boolean;
  check: WriterCheck | undefined;
  onRemove: () => void;
  onBan: () => void;
  onCheck: () => void;
  onShowWriter?: () => void;
}) {
  const copy = REPLY_COPY[lang];
  const am = lang === 'am';
  const commenter = reply.commenter;
  const removed = reply.status === 'removed';
  return (
    <article className="reply-card" data-removed={removed}>
      {reply.confession && <PostBlock post={reply.confession} lang={lang} />}

      <section className="reply-section reply-body" aria-label={copy.replyLabel}>
        <div className="reply-section-head">
          <span className="reply-label">{copy.replyLabel}</span>
          {reply.asConfessor && <AuthorBadge lang={lang} />}
          {removed && <span className="reply-removed-badge">{copy.removed}</span>}
          <span className="report-time">{relTime(reply.createdAt, am)}</span>
        </div>
        {reply.replyTo && <ReplyContext replyTo={reply.replyTo} lang={lang} />}
        {reply.content && <p className="reply-text">{reply.content}</p>}
        {reply.media?.kind === 'photo' && (
          <a className="reply-media-link" href={reply.media.url} target="_blank" rel="noopener noreferrer">
            <img className="reply-media-photo" src={reply.media.url} alt={am ? 'የተያያዘ ፎቶ' : 'Comment photo'} loading="lazy" />
          </a>
        )}
        {reply.media?.kind === 'voice' && (
          <div className="reply-media-voice">
            <audio className="reply-media-audio" controls preload="metadata" src={reply.media.url} />
            {reply.media.seconds ? <span className="reply-media-dur">{reply.media.seconds}s</span> : null}
          </div>
        )}
      </section>

      <WhoReplied commenter={commenter} lang={lang} check={check} onCheck={onCheck} asConfessor={reply.asConfessor} />

      <div className="reply-actions">
        {!removed && (
          <button type="button" className="mod-btn mod-btn-reject" disabled={busy} onClick={onRemove}>
            {copy.remove}
          </button>
        )}
        {commenter && (
          <button
            type="button"
            className={`mod-btn ${commenter.isBanned ? 'mod-btn-approve' : 'mod-btn-reject'}`}
            disabled={busy}
            onClick={onBan}
          >
            {commenter.isBanned ? copy.unban : copy.ban}
          </button>
        )}
        {commenter && onShowWriter && (
          <button type="button" className="pill-btn" onClick={onShowWriter}>
            {copy.byWriter}
          </button>
        )}
      </div>
    </article>
  );
}

/* The Replies page: every reply in the app, newest first, each with its post. */
export function RepliesSection(
  props: ReplyApiProps & {
    refreshKey?: number;
    /* A writer named in a link from a bot alert. Like "All replies by this person", it includes removed replies. */
    initialWriter?: { id: string; title: string } | null;
  },
) {
  const { token, lang, onUnauthorized, onError, refreshKey, initialWriter } = props;
  const copy = REPLY_COPY[lang];
  const [filter, setFilter] = useState<ReplyFilter>(initialWriter ? 'all' : 'published');
  const [writer, setWriter] = useState<{ id: string; title: string } | null>(initialWriter ?? null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AdminReply[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const { busyId, checks, removeReply, changeBan, checkTelegram } = useReplyActions(props, setItems);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 240);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ status: filter, page: String(page) });
    if (writer) params.set('userId', writer.id);
    if (debouncedSearch) params.set('search', debouncedSearch);
    fetch(`${API}/staff/comments?${params}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        if (!res.ok) throw new Error(body?.error?.message ?? REPLY_COPY[lang].loadFailed);
        if (!active) return;
        setItems(Array.isArray(body?.items) ? body.items : []);
        setTotal(Number(body?.total) || 0);
      })
      .catch((err) => {
        if (active) onError(err instanceof Error ? err.message : REPLY_COPY[lang].loadFailed);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, lang, filter, writer, debouncedSearch, page, refreshKey, onUnauthorized, onError]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const showWriter = (commenter: Commenter) => {
    setWriter({ id: commenter.id, title: writerTitle(commenter, copy) });
    setFilter('all');
    setPage(1);
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <div className="admin-seg" role="tablist" aria-label={copy.filterLabel}>
        {(['published', 'removed', 'all'] as ReplyFilter[]).map((key) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={filter === key}
            className="admin-seg-btn"
            onClick={() => {
              setFilter(key);
              setPage(1);
            }}
          >
            <span>{copy.filters[key]}</span>
          </button>
        ))}
      </div>

      <div className="admin-section-search">
        <AdminSearchField
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
          placeholder={copy.searchPlaceholder}
          clearLabel={copy.clearSearch}
        />
      </div>

      {writer && (
        <div className="reply-writer-filter">
          <span>{copy.writerChip(writer.title)}</span>
          <button
            type="button"
            className="pill-btn"
            onClick={() => {
              setWriter(null);
              setFilter('published');
              setPage(1);
            }}
          >
            {copy.clearWriter} ✕
          </button>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="admin-empty" role="status">{copy.loading}</div>
      ) : items.length === 0 ? (
        <div className="admin-empty">
          <strong>{copy.emptyTitle}</strong>
          {debouncedSearch
            ? copy.emptySearch
            : writer
              ? copy.emptyWriter
              : filter === 'removed'
                ? copy.emptyRemoved
                : copy.emptyVisible}
        </div>
      ) : (
        <div className="reply-list" aria-busy={loading}>
          {items.map((reply) => (
            <ReplyCard
              key={reply.id}
              reply={reply}
              lang={lang}
              busy={busyId === reply.id}
              check={reply.commenter ? checks[reply.commenter.id] : undefined}
              onRemove={() => void removeReply(reply)}
              onBan={() => void changeBan(reply)}
              onCheck={() => reply.commenter && void checkTelegram(reply.commenter)}
              onShowWriter={reply.commenter && reply.commenter.id !== writer?.id ? () => showWriter(reply.commenter!) : undefined}
            />
          ))}
        </div>
      )}

      <div className="user-pagination">
        <span>{total} · {page}/{pages}</span>
        <div>
          <button type="button" className="pill-btn" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
            {copy.previous}
          </button>
          <button type="button" className="pill-btn" disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)}>
            {copy.next}
          </button>
        </div>
      </div>
    </>
  );
}

/* One confession's replies, opened from its History card. */
export function ConfessionReplies(props: ReplyApiProps & { confessionId: string; id?: string }) {
  const { token, lang, onUnauthorized, onError, confessionId } = props;
  const copy = REPLY_COPY[lang];
  const [items, setItems] = useState<AdminReply[] | null>(null);
  const [threadSearch, setThreadSearch] = useState('');
  const updateItems = useCallback(
    (update: (prev: AdminReply[]) => AdminReply[]) => setItems((prev) => update(prev ?? [])),
    [],
  );
  const { busyId, checks, removeReply, changeBan, checkTelegram } = useReplyActions(props, updateItems);

  useEffect(() => {
    let active = true;
    fetch(`${API}/staff/confessions/${encodeURIComponent(confessionId)}/comments`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        if (!res.ok) throw new Error(body?.error?.message ?? REPLY_COPY[lang].loadFailed);
        if (active) setItems(Array.isArray(body?.items) ? body.items : []);
      })
      .catch((err) => {
        if (!active) return;
        setItems([]);
        onError(err instanceof Error ? err.message : REPLY_COPY[lang].loadFailed);
      });
    return () => {
      active = false;
    };
  }, [token, lang, confessionId, onUnauthorized, onError]);

  const needle = threadSearch.trim().toLowerCase();
  const filteredItems = items
    ? !needle
      ? items
      : items.filter((reply) => {
          const who = reply.commenter;
          const haystack = [
            reply.content,
            who?.alias ?? '',
            who?.name ?? '',
            who?.username ?? '',
            who?.telegramId ?? '',
          ].join(' ').toLowerCase();
          return haystack.includes(needle);
        })
    : null;

  return (
    <div className="history-replies" id={props.id}>
      {items && items.length > 0 && (
        <div className="admin-section-search">
          <AdminSearchField
            value={threadSearch}
            onChange={setThreadSearch}
            placeholder={copy.searchPostRepliesPlaceholder}
            clearLabel={copy.clearSearch}
          />
        </div>
      )}
      {filteredItems === null ? (
        <div className="admin-empty" role="status">{copy.loading}</div>
      ) : filteredItems.length === 0 ? (
        <div className="admin-empty">{needle ? copy.emptySearch : copy.panelEmpty}</div>
      ) : (
        <div className="reply-list">
          {filteredItems.map((reply) => (
            <ReplyCard
              key={reply.id}
              reply={reply}
              lang={lang}
              busy={busyId === reply.id}
              check={reply.commenter ? checks[reply.commenter.id] : undefined}
              onRemove={() => void removeReply(reply)}
              onBan={() => void changeBan(reply)}
              onCheck={() => reply.commenter && void checkTelegram(reply.commenter)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
