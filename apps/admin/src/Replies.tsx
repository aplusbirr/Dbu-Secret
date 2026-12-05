import { useCallback, useEffect, useState } from 'react';
import { GlobeIcon } from './icons';
import { API, KindBadge, initialsOf, padNum, relTime } from './shared';

/* Who wrote a reply. Only Telegram-verified accounts carry a name, @username and ID. */
export interface Commenter {
  id: string;
  alias: string | null;
  name: string | null;
  username: string | null;
  telegramId: string | null;
  kind: 'telegram' | 'web';
  isBanned: boolean;
}

export interface AdminReply {
  id: string;
  content: string;
  status: string;
  createdAt: string;
  commenter: Commenter | null;
  /* Present in the all-replies list; the per-confession list already knows its confession. */
  confession?: { id: string; number: number | null; status: string; snippet: string };
}

export interface ReplyApiProps {
  token: string;
  lang: 'en' | 'am';
  onUnauthorized: () => void;
  onToast: (message: string) => void;
  onError: (message: string | null) => void;
}

type ReplyFilter = 'published' | 'removed' | 'all';

const PAGE_SIZE = 25;

const REPLY_COPY = {
  en: {
    filterLabel: 'Which replies',
    filters: { published: 'Visible', removed: 'Removed', all: 'All' } as Record<ReplyFilter, string>,
    loading: 'Loading replies…',
    emptyTitle: 'No replies here',
    emptyVisible: 'When students reply to confessions, the replies show up here.',
    emptyRemoved: 'No reply has been removed yet.',
    emptyWriter: 'This person has no replies in this view.',
    panelEmpty: 'No replies on this confession yet.',
    writerChip: (name: string) => `Replies by ${name}`,
    clearWriter: 'Show everyone',
    unknownWriter: 'Unknown writer',
    unknownName: 'Name not known yet',
    noUsername: 'No @username',
    webRef: (id: string) => `Browser #${id.slice(0, 8).toUpperCase()}`,
    inApp: (alias: string) => `In the app: ${alias}`,
    banned: 'Banned',
    removed: 'Removed',
    onConfession: (number: string) => `On ${number}`,
    confessionDeleted: 'confession deleted',
    remove: 'Remove reply',
    ban: 'Ban',
    unban: 'Unban',
    byWriter: 'All replies by this person',
    confirmRemove: 'Remove this reply? It will no longer show in the app. The record is kept.',
    confirmBan: (name: string) => `Ban ${name}? They will no longer be able to post confessions, reply or react.`,
    confirmUnban: (name: string) => `Lift the ban on ${name}?`,
    removedToast: 'Reply removed',
    bannedToast: 'User banned',
    unbannedToast: 'Ban lifted',
    loadFailed: 'Could not load replies.',
    actionFailed: 'Could not update this reply.',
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
    panelEmpty: 'በዚህ ኑዛዜ ላይ እስካሁን ምላሽ የለም።',
    writerChip: (name: string) => `የ${name} ምላሾች`,
    clearWriter: 'ሁሉንም አሳይ',
    unknownWriter: 'ያልታወቀ ጸሐፊ',
    unknownName: 'ስሙ ገና አልታወቀም',
    noUsername: 'የተጠቃሚ ስም የለም',
    webRef: (id: string) => `አሳሽ #${id.slice(0, 8).toUpperCase()}`,
    inApp: (alias: string) => `በመተግበሪያው፦ ${alias}`,
    banned: 'የታገደ',
    removed: 'ተወግዷል',
    onConfession: (number: string) => `በ${number} ላይ`,
    confessionDeleted: 'ኑዛዜው ተሰርዟል',
    remove: 'ምላሹን አስወግድ',
    ban: 'አግድ',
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
    previous: 'የቀድሞ',
    next: 'ቀጣይ',
  },
};

type ReplyCopy = (typeof REPLY_COPY)['en'];

/* What the admin calls this writer in headings and confirmations. */
function writerTitle(commenter: Commenter, copy: ReplyCopy): string {
  if (commenter.kind === 'web') return copy.webRef(commenter.id);
  return commenter.name ?? (commenter.username ? `@${commenter.username}` : commenter.telegramId ?? copy.unknownName);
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

/* Remove and ban, shared by the Replies page and a History card's replies. */
function useReplyActions(props: ReplyApiProps, setItems: (update: (prev: AdminReply[]) => AdminReply[]) => void) {
  const copy = REPLY_COPY[props.lang];
  const [busyId, setBusyId] = useState<string | null>(null);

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
    // Every reply this person wrote on screen shows the new state.
    setItems((prev) =>
      prev.map((item) =>
        item.commenter?.id === commenter.id ? { ...item, commenter: { ...item.commenter, isBanned: banned } } : item,
      ),
    );
    props.onToast(banned ? copy.bannedToast : copy.unbannedToast);
  };

  return { busyId, removeReply, changeBan };
}

function ReplyCard({
  reply,
  lang,
  busy,
  onRemove,
  onBan,
  onShowWriter,
}: {
  reply: AdminReply;
  lang: 'en' | 'am';
  busy: boolean;
  onRemove: () => void;
  onBan: () => void;
  onShowWriter?: () => void;
}) {
  const copy = REPLY_COPY[lang];
  const am = lang === 'am';
  const commenter = reply.commenter;
  const removed = reply.status === 'removed';
  const telegram = commenter?.kind === 'telegram';
  return (
    <article className="reply-card" data-removed={removed}>
      <div className="reply-writer">
        <span className="user-avatar" data-kind={commenter?.kind ?? 'web'} aria-hidden="true">
          {telegram ? initialsOf(commenter.name ?? commenter.username ?? '#') : <GlobeIcon />}
        </span>
        <div className="reply-writer-id">
          <div className="reply-writer-title">
            <strong>{commenter ? writerTitle(commenter, copy) : copy.unknownWriter}</strong>
            {commenter?.isBanned && <span className="managed-user-state" data-banned="true">{copy.banned}</span>}
            {removed && <span className="reply-removed-badge">{copy.removed}</span>}
            <span className="report-time">{relTime(reply.createdAt, am)}</span>
          </div>
          {commenter && (
            <div className="managed-user-sub">
              <KindBadge kind={commenter.kind} am={am} />
              {telegram &&
                (commenter.username ? (
                  <a
                    className="user-handle"
                    href={`https://t.me/${encodeURIComponent(commenter.username)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    @{commenter.username}
                  </a>
                ) : (
                  <span className="user-handle" data-none="true">{copy.noUsername}</span>
                ))}
              {commenter.telegramId && <span className="user-tgid">ID {commenter.telegramId}</span>}
              {commenter.alias && <span className="reply-alias">{copy.inApp(commenter.alias)}</span>}
            </div>
          )}
        </div>
      </div>

      <p className="reply-text">{reply.content}</p>

      {reply.confession && (
        <p className="reply-on">
          <strong>{copy.onConfession(padNum(reply.confession.number))}</strong>
          {reply.confession.status === 'removed' && <em> · {copy.confessionDeleted}</em>}
          <span> · “{reply.confession.snippet}”</span>
        </p>
      )}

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

/* The Replies page: every reply in the app, newest first. */
export function RepliesSection(props: ReplyApiProps & { refreshKey?: number }) {
  const { token, lang, onUnauthorized, onError, refreshKey } = props;
  const copy = REPLY_COPY[lang];
  const [filter, setFilter] = useState<ReplyFilter>('published');
  const [writer, setWriter] = useState<{ id: string; title: string } | null>(null);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AdminReply[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const { busyId, removeReply, changeBan } = useReplyActions(props, setItems);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ status: filter, page: String(page) });
    if (writer) params.set('userId', writer.id);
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
  }, [token, lang, filter, writer, page, refreshKey, onUnauthorized, onError]);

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
          {writer ? copy.emptyWriter : filter === 'removed' ? copy.emptyRemoved : copy.emptyVisible}
        </div>
      ) : (
        <div className="reply-list" aria-busy={loading}>
          {items.map((reply) => (
            <ReplyCard
              key={reply.id}
              reply={reply}
              lang={lang}
              busy={busyId === reply.id}
              onRemove={() => void removeReply(reply)}
              onBan={() => void changeBan(reply)}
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
  const updateItems = useCallback(
    (update: (prev: AdminReply[]) => AdminReply[]) => setItems((prev) => update(prev ?? [])),
    [],
  );
  const { busyId, removeReply, changeBan } = useReplyActions(props, updateItems);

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

  return (
    <div className="history-replies" id={props.id}>
      {items === null ? (
        <div className="admin-empty" role="status">{copy.loading}</div>
      ) : items.length === 0 ? (
        <div className="admin-empty">{copy.panelEmpty}</div>
      ) : (
        <div className="reply-list">
          {items.map((reply) => (
            <ReplyCard
              key={reply.id}
              reply={reply}
              lang={lang}
              busy={busyId === reply.id}
              onRemove={() => void removeReply(reply)}
              onBan={() => void changeBan(reply)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
