import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CommentItem, Confession } from '../data';
import {
  COMMENT_MAX,
  deleteRemoteComment,
  demoThread,
  editComment,
  failureNote,
  loadComments,
  postComment,
  refusalCode,
  reportComment,
  setCommentDislike,
  setCommentLike,
} from '../api';
import {
  appendComment,
  deleteComment,
  ensureAlias,
  readCommentDislikes,
  readCommentLikes,
  readComments,
  toggleCommentDislike,
  toggleCommentLike,
  updateComment as updateLocalComment,
} from '../storage';
import {
  confessionAuthorPersona,
  ensureAvatarLook,
  resolveThreadPersonas,
  subscribeAvatarLook,
  type AvatarLook,
} from '../avatar';
import {
  REPLIES_SHOWN,
  THREADS_SHOWN,
  displayCommentVotes,
  foldReplies,
  growWindow,
  mergeArrivals,
  orderThreads,
  rankThreads,
  revealThread,
  threadOf,
  usesDeviceComments,
  type ThreadSort,
} from '../commentThread';
import { onScreen, startCommentPoll } from '../commentPoll';
import { commentRefusals } from '../commentRefusals';
import { holdReadingPosition } from '../readingPosition';
import {
  IconCamera,
  IconCheck,
  IconChevron,
  IconClose,
  IconFlag,
  IconMic,
  IconMore,
  IconPencil,
  IconPlay,
  IconSend,
  IconTrash,
} from './Icons';
import { CommentRow } from './CommentRow';
import { UserAvatar } from './UserAvatar';
import { haptic, tgUser, useTelegramBack, webApp } from '../telegram';
import '../comments.css';

async function compressPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const max = 1600;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no-canvas');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.78);
}

function parseDataUrl(url: string): { mime: string; data: string } | null {
  const match = /^data:([^;,\s]+)(?:;[^,]*)?;base64,(.+)$/.exec(url);
  if (!match?.[1] || !match[2]) return null;
  return { mime: match[1].toLowerCase(), data: match[2] };
}

function preferredVoiceMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

interface Props {
  confession: Confession;
  lang: 'en' | 'am';
  onClose: () => void;
  onCount: (count: number) => void;
  /** Open at this comment: expand its thread, scroll to it and mark it for a moment. */
  focusCommentId?: string | null;
}

function humanTime(value: string, am: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return am ? 'አሁን' : 'just now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return date.toLocaleDateString(am ? 'am-ET' : 'en-GB', { day: 'numeric', month: 'short' });
}

const STARTERS = {
  en: ['Relatable', 'Stay strong', 'Needed to read this'],
  am: ['እውነት ነው', 'አይዞህ', 'ይህን ማንበብ ነበረብኝ'],
};

/**
 * The comments under one confession, Facebook style: threads one level deep, shared likes, Reply on every
 * comment, and "Author" comments from the confessor. Demo confessions (offline) keep their comments,
 * likes, photos and voice notes on this device; the live app keeps everything on the server.
 */
export function CommentsSheet({ confession, lang, onClose, onCount, focusCommentId = null }: Props) {
  const demo = usesDeviceComments(confession.id);
  const source: 'live' | 'local' = demo ? 'local' : 'live';

  const [items, setItems] = useState<CommentItem[]>([]);
  const [viewerIsAuthor, setViewerIsAuthor] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<ThreadSort>('relevant');
  /* The "Most relevant" order as it stood when the list loaded (or the sort changed): it holds still while
     people like and reply, instead of jumping under their thumb. */
  const [ranking, setRanking] = useState<Record<string, number>>({});
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>(() => readCommentLikes());
  const [dislikedMap, setDislikedMap] = useState<Record<string, boolean>>(() => readCommentDislikes());
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [menuId, setMenuId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [contextExpanded, setContextExpanded] = useState(false);
  /* How many threads show before "View more comments". It grows so nothing on screen slips behind the button. */
  const [shown, setShown] = useState(THREADS_SHOWN);
  /* Comments that just arrived live, marked for a moment. */
  const [freshIds, setFreshIds] = useState<Record<string, true>>({});

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [asConfessor, setAsConfessor] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [voice, setVoice] = useState<{ url: string; seconds: number } | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micUnavailable, setMicUnavailable] = useState(() => (
    typeof navigator === 'undefined'
    || !navigator.mediaDevices?.getUserMedia
    || typeof MediaRecorder === 'undefined'
  ));

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [commentMutationId, setCommentMutationId] = useState<string | null>(null);
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('other');
  const [reporting, setReporting] = useState(false);
  const [reportedCommentIds, setReportedCommentIds] = useState<Record<string, boolean>>({});
  const [reportNote, setReportNote] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const likesInFlight = useRef(new Set<string>());
  const focusedRef = useRef<string | null>(null);
  const focusTimers = useRef<number[]>([]);
  /* The list as last changed. Async work (sending, deleting, live checks) changes this, never a stale render's copy. */
  const itemsRef = useRef<CommentItem[]>([]);
  const sortRef = useRef<ThreadSort>('relevant');
  const rankRef = useRef<Record<string, number>>({});
  const listRef = useRef<HTMLDivElement>(null);
  /* Where the next live check starts, by the server's clock (null: no live checks). */
  const pollFromRef = useRef<string | null>(null);
  /* Undoes how far a live change pushed the comment someone was reading; run once the change is on screen. */
  const restoreRef = useRef<(() => void) | null>(null);
  /* Comments deleted here: a live check already on its way must not bring them back. */
  const removedRef = useRef(new Set<string>());

  const num = confession.number > 0 ? `#${confession.number}` : lang === 'am' ? 'በግምገማ ላይ' : 'In review';
  const [youName] = useState(() => ensureAlias());
  const [youLook, setYouLook] = useState<AvatarLook>(() =>
    ensureAvatarLook(tgUser?.id ? String(tgUser.id) : youName),
  );
  useEffect(() => subscribeAvatarLook(setYouLook), []);
  const confessorPersona = useMemo(() => confessionAuthorPersona(confession.id), [confession.id]);
  const confessorName = confessorPersona.name;
  /* The confessor answers on their own confession as "Author" or as themselves; demo threads show both. */
  const canChooseName = viewerIsAuthor || demo;

  const t = lang === 'am'
    ? {
        title: 'አስተያየቶች',
        sub: (n: number) => `${n} ምላሾች · ስም-አልባ ውይይት`,
        emptyTitle: 'እስካሁን አስተያየት የለም',
        empty: 'መጀመሪያውን ምላሽ ይስጡ። ማንነትዎ አይታወቅም።',
        writeComment: 'አስተያየት ይጻፉ…',
        writeReply: 'ምላሽ ይጻፉ…',
        send: 'ላክ',
        failed: 'አልተላከም። እንደገና ይሞክሩ።',
        replyGone: 'ያ አስተያየት ተወግዷል። መልስዎ እዚሁ አለ፤ እንደ አዲስ አስተያየት መላክ ይችላሉ።',
        loadFailed: 'አስተያየቶችን መጫን አልተቻለም።',
        report: 'ሪፖርት',
        sendReport: 'ሪፖርት ላክ',
        reportSent: 'ሪፖርቱ ተልኳል።',
        reportCancel: 'ተው',
        reportReasons: [
          ['harassment', 'ትንኮሳ'],
          ['hate_speech', 'ጥላቻ ንግግር'],
          ['privacy_violation', 'የግል መረጃ'],
          ['impersonation', 'ማስመሰል'],
          ['self_harm', 'ራስን መጉዳት'],
          ['other', 'ሌላ'],
        ],
        replyingTo: (name: ReactNode) => <>ለ<strong>{name}</strong> መልስ እየሰጡ ነው</>,
        cancelReply: 'ሰርዝ',
        anon: 'ስም-የለሽ',
        author: 'ጸሐፊ',
        close: 'ዝጋ',
        addPhoto: 'ፎቶ አክል',
        record: 'ድምጽ ቅረጽ',
        recording: 'በመቅረጽ ላይ',
        stop: 'ቅረጽ አቁም',
        photoAlt: 'የተያያዘ ፎቶ',
        voiceLabel: 'የድምጽ መልእክት',
        remove: 'አስወግድ',
        micDenied: 'ማይክሮፎኑ አልተፈቀደም። በአሳሹ ቅንብር ይፍቀዱ።',
        badPhoto: 'ይህ ፎቶ አልተስማማም። ሌላ ይምረጡ።',
        bigPhoto: 'ፎቶው በጣም ትልቅ ነው። ትንሹን ይምረጡ።',
        sortLabel: 'አስተያየቶችን ደርድር',
        sortRelevant: 'በጣም ተዛማጅ',
        sortNewest: 'አዲስ',
        sortOldest: 'ቀደምት',
        viewMore: (n: number) => `ተጨማሪ ${n} ምላሾችን ይመልከቱ`,
        hideReplies: 'ምላሾችን ደብቅ',
        moreComments: 'ተጨማሪ አስተያየቶችን ይመልከቱ',
        tryAgain: 'አልተሳካም። እንደገና ይሞክሩ።',
        more: 'ተጨማሪ አማራጮች',
        commentAs: 'የሚለጥፉበት ስም',
        edit: 'አርትዕ',
        save: 'አስቀምጥ',
        cancel: 'ተው',
        del: 'አጥፋ',
        delConfirm: 'ይጥፋ?',
        readFull: 'ሙሉውን አሳይ',
        readLess: 'አሳንስ',
        startersLabel: 'ፈጣን ምላሾች',
        justNow: 'አሁን',
      }
    : {
        title: 'Comments',
        sub: (n: number) => `${n} ${n === 1 ? 'reply' : 'replies'} · anonymous thread`,
        emptyTitle: 'No comments yet',
        empty: 'Start the conversation. Nobody sees who you are.',
        writeComment: 'Write a comment…',
        writeReply: 'Write a reply…',
        send: 'Send',
        failed: 'Could not send. Try again.',
        replyGone: 'That comment was removed. Your reply is still here, so you can post it as a new comment.',
        loadFailed: 'Could not load live comments.',
        report: 'Report',
        sendReport: 'Send report',
        reportSent: 'Report submitted.',
        reportCancel: 'Cancel',
        reportReasons: [
          ['harassment', 'Harassment'],
          ['hate_speech', 'Hate speech'],
          ['privacy_violation', 'Privacy violation'],
          ['impersonation', 'Impersonation'],
          ['self_harm', 'Self-harm concern'],
          ['other', 'Other'],
        ],
        replyingTo: (name: ReactNode) => <>Replying to <strong>{name}</strong></>,
        cancelReply: 'Cancel',
        anon: 'Anonymous',
        author: 'Author',
        close: 'Close',
        addPhoto: 'Add photo',
        record: 'Record voice note',
        recording: 'Recording',
        stop: 'Stop recording',
        photoAlt: 'Attached photo',
        voiceLabel: 'Voice note',
        remove: 'Remove',
        micDenied: 'Microphone access was refused. Allow it in browser settings.',
        badPhoto: 'That photo could not be used. Pick another.',
        bigPhoto: 'That photo is too large. Pick a smaller one.',
        sortLabel: 'Sort comments',
        sortRelevant: 'Most relevant',
        sortNewest: 'Newest',
        sortOldest: 'Oldest',
        viewMore: (n: number) => `View ${n} more ${n === 1 ? 'reply' : 'replies'}`,
        hideReplies: 'Hide replies',
        moreComments: 'View more comments',
        tryAgain: "That didn't work. Try again.",
        more: 'More options',
        commentAs: 'Comment as',
        edit: 'Edit',
        save: 'Save',
        cancel: 'Cancel',
        del: 'Delete',
        delConfirm: 'Delete?',
        readFull: 'Show full post',
        readLess: 'Collapse',
        startersLabel: 'Quick starters',
        justNow: 'just now',
      };
  // Refusals in the reader's language, by the code the server sends.
  const refusals = commentRefusals(lang);

  const personas = useMemo(
    () => resolveThreadPersonas(confession.id, items, youName, youLook),
    [confession.id, items, youName, youLook],
  );

  const authorOf = (item: CommentItem): string => {
    const found = personas.get(item.id);
    if (found) return found.name;
    if (item.asConfessor) return confessorName;
    if (item.mine) return youName;
    return t.anon;
  };

  /** "@name" at the start of a reply that answers another reply (a reply to the top comment needs none). */
  const mentionOf = (item: CommentItem): string | null => {
    if (!item.parentId || !item.replyToId || item.replyToId === item.parentId) return null;
    const name = personas.get(item.replyToId)?.name;
    return name ? `@${name}` : null;
  };

  // A comment posted after the ranking (the viewer's own, or one that arrived live) goes first, where it is seen.
  const threads = useMemo(() => orderThreads(items, sort, ranking), [items, sort, ranking]);

  /** Thread ids in display order, for a list that may be newer than this render. */
  const threadOrder = (list: CommentItem[]) =>
    orderThreads(list, sortRef.current, rankRef.current).map((thread) => thread.comment.id);

  const rankNow = (list: CommentItem[]) => {
    const ranks = rankThreads(list, (item) => {
      const votes = displayCommentVotes(item, source, Boolean(likedMap[item.id]), Boolean(dislikedMap[item.id]));
      return votes.likes - votes.dislikes;
    });
    rankRef.current = ranks;
    setRanking(ranks);
  };

  /** Shows a freshly loaded list as it is: the card's count and the thread window stay as they were. */
  const showList = (list: CommentItem[]) => {
    itemsRef.current = list;
    setItems(list);
  };

  /**
   * Applies a change to the latest list, so a send, a delete and a live check can't undo each other. Every thread that
   * was on screen stays there, and the card's count follows the list.
   */
  const commitItems = (change: (prev: CommentItem[]) => CommentItem[]) => {
    const prev = itemsRef.current;
    const next = change(prev);
    if (next === prev) return;
    itemsRef.current = next;
    setItems(next);
    const before = threadOrder(prev);
    const after = threadOrder(next);
    setShown((n) => growWindow(n, before, after));
    if (next.length !== prev.length) onCount(next.length);
  };

  /** Comments a live check found: new ones join the list where the sort puts them, marked for a moment. */
  const receive = (incoming: CommentItem[]) => {
    const { added } = mergeArrivals(itemsRef.current, incoming, removedRef.current);
    if (added.length === 0) return;
    // Measured before the change, so comments landing above don't push what someone is reading.
    restoreRef.current = holdReadingPosition(listRef.current);
    commitItems((prev) => mergeArrivals(prev, added).items);
    const fresh = added.filter((item) => !item.mine).map((item) => item.id);
    if (fresh.length === 0) return;
    setFreshIds((prev) => ({ ...prev, ...Object.fromEntries(fresh.map((id) => [id, true as const])) }));
    focusTimers.current.push(
      window.setTimeout(() => {
        setFreshIds((prev) => {
          const next = { ...prev };
          for (const id of fresh) delete next[id];
          return next;
        });
      }, 2600),
    );
  };

  useLayoutEffect(() => {
    restoreRef.current?.();
    restoreRef.current = null;
  }, [items]);

  useEffect(() => {
    let alive = true;
    setNote(null);

    if (demo) {
      const local = [...demoThread(confession.id), ...readComments(confession.id)];
      showList(local);
      rankNow(local);
      setLoading(false);
      return;
    }

    setLoading(true);
    pollFromRef.current = null;
    loadComments(confession.id)
      .then((result) => {
        if (!alive) return;
        showList(result.items);
        pollFromRef.current = result.pollFrom;
        rankNow(result.items);
        setViewerIsAuthor(result.viewerIsAuthor);
        // On their own confession, the confessor answers as "Author" unless they switch.
        setAsConfessor(result.viewerIsAuthor);
      })
      .catch(() => {
        if (!alive) return;
        showList([]);
        setNote(t.loadFailed);
      })
      .finally(() => alive && setLoading(false));

    return () => {
      alive = false;
    };
  }, [confession.id, demo, lang]);

  // While the comments are open and the app is on screen, new comments and replies arrive on their own.
  useEffect(() => {
    const from = pollFromRef.current;
    if (demo || loading || !from) return;
    const poll = startCommentPoll({
      pollFrom: from,
      load: (since) => loadComments(confession.id, since),
      onItems: receive,
      everyMs: 5000,
      visible: () => onScreen(document, webApp),
    });
    // Back on screen (the page shows again, or Telegram brings the app back): check at once, not at the next tick.
    const onVisibility = () => {
      if (onScreen(document, webApp)) poll.poke();
    };
    document.addEventListener('visibilitychange', onVisibility);
    webApp?.onEvent?.('activated', onVisibility);
    return () => {
      poll.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      webApp?.offEvent?.('activated', onVisibility);
    };
  }, [confession.id, demo, loading]);

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setRecordSeconds(Math.max(0, Math.floor((Date.now() - startedRef.current) / 1000)));
    }, 250);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 38), 116)}px`;
  }, [draft]);

  // Opened from a link to one comment: once the thread has loaded, open that comment's thread, scroll to
  // it and mark it for the same 2.6 s the feed marks a linked post. A comment that is gone changes nothing.
  useEffect(() => {
    if (loading || !focusCommentId || focusedRef.current === focusCommentId) return;
    focusedRef.current = focusCommentId;
    const top = threadOf(items, focusCommentId);
    if (!top) return;
    setShown((n) => revealThread(n, threadOrder(items), top));
    setExpanded((prev) => ({ ...prev, [top]: true }));
    focusTimers.current.push(
      window.setTimeout(() => {
        document.getElementById(`comment-${focusCommentId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightId(focusCommentId);
      }, 80),
      window.setTimeout(() => setHighlightId(null), 2600),
    );
  }, [loading, focusCommentId, items]);

  useEffect(() => () => focusTimers.current.forEach((timer) => window.clearTimeout(timer)), []);

  // A tap outside the open "···" menu closes it.
  useEffect(() => {
    if (!menuId) return;
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.cmt-menu-wrap')) setMenuId(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuId]);

  const patchItem = (id: string, patch: Partial<CommentItem>) =>
    commitItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const changeSort = (next: ThreadSort) => {
    sortRef.current = next;
    setSort(next);
    rankNow(itemsRef.current);
    setShown(THREADS_SHOWN);
    haptic('tap');
  };

  const startReply = (item: CommentItem) => {
    setReplyTo(item);
    setConfirmDeleteId(null);
    setMenuId(null);
    haptic('tap');
    textareaRef.current?.focus();
  };

  const voteComment = async (item: CommentItem, kind: 'like' | 'dislike') => {
    if (source === 'local') {
      const active = kind === 'like' ? toggleCommentLike(item.id) : toggleCommentDislike(item.id);
      setLikedMap(readCommentLikes());
      setDislikedMap(readCommentDislikes());
      haptic(active ? 'success' : 'tap');
      return;
    }
    if (likesInFlight.current.has(item.id)) return;
    likesInFlight.current.add(item.id);
    const before = {
      likes: item.likes ?? 0,
      dislikes: item.dislikes ?? 0,
      liked: item.liked === true,
      disliked: item.disliked === true,
    };
    const nextActive = kind === 'like' ? !before.liked : !before.disliked;
    const optimistic = kind === 'like'
      ? {
          liked: nextActive,
          disliked: nextActive ? false : before.disliked,
          likes: Math.max(0, before.likes + (nextActive ? 1 : -1)),
          dislikes: nextActive && before.disliked ? Math.max(0, before.dislikes - 1) : before.dislikes,
        }
      : {
          disliked: nextActive,
          liked: nextActive ? false : before.liked,
          dislikes: Math.max(0, before.dislikes + (nextActive ? 1 : -1)),
          likes: nextActive && before.liked ? Math.max(0, before.likes - 1) : before.likes,
        };
    // Shown at once, then corrected by the server's counts, or put back if it fails.
    patchItem(item.id, optimistic);
    haptic(nextActive ? 'success' : 'tap');
    try {
      const updated = kind === 'like'
        ? await setCommentLike(confession.id, item.id, nextActive)
        : await setCommentDislike(confession.id, item.id, nextActive);
      patchItem(item.id, updated);
    } catch (cause) {
      patchItem(item.id, before);
      setNote(failureNote(cause, t.tryAgain, refusals));
      haptic('error');
    } finally {
      likesInFlight.current.delete(item.id);
    }
  };

  const beginEdit = (item: CommentItem) => {
    setEditingId(item.id);
    setEditDraft(item.content);
    setConfirmDeleteId(null);
    haptic('tap');
  };

  const commitEdit = async (item: CommentItem) => {
    const nextContent = editDraft.trim();
    if (!nextContent || commentMutationId) return;
    setCommentMutationId(item.id);
    setNote(null);
    try {
      if (item.isLocal) updateLocalComment(confession.id, item.id, nextContent);
      else if (source === 'live' && item.mine) await editComment(confession.id, item.id, nextContent);
      else return;
      patchItem(item.id, { content: nextContent });
      setEditingId(null);
      setEditDraft('');
      haptic('success');
    } catch (cause) {
      setNote(failureNote(cause, t.tryAgain, refusals));
      haptic('error');
    } finally {
      setCommentMutationId(null);
    }
  };

  const confirmDelete = async (item: CommentItem) => {
    if (commentMutationId) return;
    setCommentMutationId(item.id);
    setNote(null);
    try {
      if (item.isLocal) deleteComment(confession.id, item.id);
      else if (source === 'live' && item.mine) await deleteRemoteComment(confession.id, item.id);
      else return;
      removedRef.current.add(item.id);
      // A top-level comment takes its thread with it.
      commitItems((prev) => prev.filter((c) => c.id !== item.id && c.parentId !== item.id));
      setConfirmDeleteId(null);
      if (replyTo && (replyTo.id === item.id || replyTo.parentId === item.id)) setReplyTo(null);
      haptic('tap');
    } catch (cause) {
      setNote(failureNote(cause, t.tryAgain, refusals));
      haptic('error');
    } finally {
      setCommentMutationId(null);
    }
  };

  const openReport = (item: CommentItem) => {
    setReportingId(item.id);
    setReportReason('other');
    setReportNote('');
    setNote(null);
  };

  const submitCommentReport = async (item: CommentItem) => {
    if (reporting) return;
    setReporting(true);
    setNote(null);
    try {
      await reportComment({
        confessionId: confession.id,
        commentId: item.id,
        reason: reportReason,
        note: reportNote.trim() || undefined,
      });
      setReportedCommentIds((current) => ({ ...current, [item.id]: true }));
      setReportingId(null);
      setReportNote('');
      setNote(t.reportSent);
      haptic('success');
    } catch (cause) {
      setNote(failureNote(cause, t.tryAgain, refusals));
      haptic('error');
    } finally {
      setReporting(false);
    }
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setNote(t.badPhoto);
      return;
    }
    try {
      const url = await compressPhoto(file);
      if (url.length > 1_500_000) {
        setNote(t.bigPhoto);
        return;
      }
      setPhoto(url);
      setVoice(null);
      setNote(null);
      haptic('tap');
    } catch {
      setNote(t.badPhoto);
      haptic('error');
    }
  };

  const toggleRecording = async () => {
    const recorder = recorderRef.current;
    if (recording && recorder) {
      recorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicUnavailable(true);
      setNote(t.micDenied);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = preferredVoiceMime();
      let rec: MediaRecorder;
      try {
        rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
      } catch {
        rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }
      chunksRef.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        const seconds = Math.max(1, Math.min(60, Math.round((Date.now() - startedRef.current) / 1000)));
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          setVoice({ url: String(reader.result), seconds });
          setPhoto(null);
          setRecording(false);
          haptic('success');
        };
        reader.readAsDataURL(blob);
      };
      startedRef.current = Date.now();
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
      setNote(null);
      haptic('tap');
      window.setTimeout(() => {
        if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      }, 60000);
    } catch {
      setMicUnavailable(true);
      setNote(t.micDenied);
      haptic('error');
    }
  };

  useEffect(() => () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const send = async () => {
    const content = draft.trim();
    const localMedia = photo
      ? ({ kind: 'photo', url: photo } as const)
      : voice
        ? ({ kind: 'voice', url: voice.url, duration: voice.seconds } as const)
        : undefined;
    const uploadMedia = photo
      ? parseDataUrl(photo) ?? undefined
      : voice
        ? (() => {
            const parsed = parseDataUrl(voice.url);
            return parsed ? { ...parsed, seconds: voice.seconds } : undefined;
          })()
        : undefined;
    if ((!content && !localMedia) || sending || content.length > COMMENT_MAX) return;
    setSending(true);
    setNote(null);
    const target = replyTo;
    const postAsAuthor = canChooseName && asConfessor;

    try {
      let saved: CommentItem;
      if (source === 'live') {
        saved = await postComment(confession.id, {
          content,
          replyToId: target?.id,
          asConfessor: viewerIsAuthor ? postAsAuthor : undefined,
          media: uploadMedia,
        });
        saved = { ...saved, createdAt: t.justNow };
      } else {
        const local = {
          id: `local-${Date.now()}`,
          content,
          createdAt: new Date().toISOString(),
          replyTo: target ? authorOf(target) : undefined,
          parentId: target ? target.parentId ?? target.id : undefined,
          replyToId: target?.id,
          asConfessor: postAsAuthor,
          media: localMedia,
        };
        appendComment(confession.id, local);
        saved = { ...local, createdAt: t.justNow, mine: !postAsAuthor, isLocal: true, likes: 0 };
      }
      // A live check may have brought this comment already; it still shows once.
      commitItems((prev) => mergeArrivals(prev, [saved]).items);
      const threadId = saved.parentId ?? saved.id;
      setShown((n) => revealThread(n, threadOrder(itemsRef.current), threadId));
      if (saved.parentId) setExpanded((prev) => ({ ...prev, [saved.parentId!]: true }));
      setDraft('');
      setPhoto(null);
      setVoice(null);
      setReplyTo(null);
      haptic('success');
      window.setTimeout(() => {
        document.getElementById(`comment-${saved.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    } catch (cause) {
      // Nothing was posted: the draft and the reply stay, so sending again is one tap. The server's reason
      // (a removed comment, a ban) is shown, so nobody retries something that cannot work.
      let gone = false;
      if (target && refusalCode(cause) === 'not_found') {
        // The comment being answered may have been removed while this sheet was open (the live check only
        // brings new comments). If it is gone, drop it and let the draft go out as a new comment.
        try {
          const fresh = await loadComments(confession.id);
          if (!fresh.items.some((c) => c.id === target.id)) {
            gone = true;
            removedRef.current.add(target.id);
            commitItems((prev) => prev.filter((c) => c.id !== target.id && c.parentId !== target.id));
            setReplyTo(null);
          }
        } catch {
          /* keep the generic note */
        }
      }
      setNote(gone ? t.replyGone : failureNote(cause, t.failed, refusals));
      haptic('error');
    } finally {
      setSending(false);
    }
  };

  const goBack = () => {
    if (lightboxUrl) setLightboxUrl(null);
    else if (menuId) setMenuId(null);
    else if (editingId) setEditingId(null);
    else if (confirmDeleteId) setConfirmDeleteId(null);
    else if (!sending) onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') goBack();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  useTelegramBack(true, goBack);

  const applyStarter = (text: string) => {
    haptic('tap');
    setDraft(text);
    textareaRef.current?.focus();
  };

  const renderMenu = (item: CommentItem, canManage: boolean, canReport: boolean) => (
    <span className="cmt-menu-wrap">
      <button
        type="button"
        className="cmt-action cmt-more-btn"
        aria-label={t.more}
        aria-haspopup="menu"
        aria-expanded={menuId === item.id}
        onClick={() => {
          haptic('tap');
          setMenuId(menuId === item.id ? null : item.id);
        }}
      >
        <IconMore width={16} height={16} />
      </button>
      {menuId === item.id && (
        <span className="cmt-menu" role="menu">
          {canManage && item.content && (
            <button type="button" role="menuitem" onClick={() => { setMenuId(null); beginEdit(item); }}>
              <IconPencil width={15} height={15} />
              <span>{t.edit}</span>
            </button>
          )}
          {canManage && (
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => {
                setMenuId(null);
                setConfirmDeleteId(item.id);
              }}
            >
              <IconTrash width={15} height={15} />
              <span>{t.del}</span>
            </button>
          )}
          {canReport && (
            <button type="button" role="menuitem" onClick={() => { setMenuId(null); openReport(item); }}>
              <IconFlag width={15} height={15} />
              <span>{t.report}</span>
            </button>
          )}
        </span>
      )}
    </span>
  );

  const renderRow = (item: CommentItem, nested: boolean) => {
    const persona = personas.get(item.id) ?? (item.asConfessor ? confessorPersona : { name: authorOf(item), look: youLook });
    const { likes, dislikes, liked, disliked } = displayCommentVotes(
      item,
      source,
      Boolean(likedMap[item.id]),
      Boolean(dislikedMap[item.id]),
    );
    const editing = editingId === item.id;
    const deleting = confirmDeleteId === item.id;
    const canManage = item.isLocal === true || (source === 'live' && item.mine === true);
    const canReport = source === 'live' && !item.isLocal && !item.mine && !reportedCommentIds[item.id];

    return (
      <CommentRow
        key={item.id}
        id={item.id}
        lang={lang}
        name={persona.name}
        look={persona.look}
        role={item.asConfessor ? 'author' : item.mine ? 'you' : null}
        mention={editing ? null : mentionOf(item)}
        text={editing ? '' : item.content}
        time={humanTime(item.createdAt, lang === 'am')}
        likes={likes}
        liked={liked}
        dislikes={dislikes}
        disliked={disliked}
        nested={nested}
        highlighted={highlightId === item.id || freshIds[item.id] === true}
        canReply={!editing}
        onLike={() => void voteComment(item, 'like')}
        onDislike={() => void voteComment(item, 'dislike')}
        onReply={() => startReply(item)}
        actions={
          editing
            ? undefined
            : canManage || canReport
              ? renderMenu(item, canManage, canReport)
              : reportedCommentIds[item.id]
                ? <span className="cmt-reported">{t.reportSent}</span>
                : undefined
        }
      >
        {item.media?.kind === 'photo' && (
          <button
            type="button"
            className="comment-photo-btn"
            onClick={() => setLightboxUrl(item.media?.url ?? null)}
            aria-label={t.photoAlt}
          >
            <img className="comment-photo" src={item.media.url} alt={t.photoAlt} loading="lazy" />
          </button>
        )}
        {item.media?.kind === 'voice' && (
          <div className="comment-voice">
            <audio controls preload="metadata" src={item.media.url} aria-label={t.voiceLabel} />
            <span className="comment-voice-time">{clock(item.media.duration ?? 0)}</span>
          </div>
        )}

        {editing && (
          <div className="comment-edit-box">
            <textarea
              value={editDraft}
              maxLength={COMMENT_MAX}
              rows={2}
              autoFocus
              onChange={(e) => setEditDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void commitEdit(item);
                }
              }}
              aria-label={t.edit}
            />
            <div className="comment-edit-actions">
              <button type="button" className="comment-edit-cancel" onClick={() => setEditingId(null)}>
                {t.cancel}
              </button>
              <button
                type="button"
                className="comment-edit-save"
                disabled={!editDraft.trim() || commentMutationId === item.id}
                onClick={() => void commitEdit(item)}
              >
                <IconCheck width={13} height={13} />
                <span>{t.save}</span>
              </button>
            </div>
          </div>
        )}

        {deleting && (
          <div className="cmt-confirm" role="group" aria-label={t.del}>
            <span>{t.delConfirm}</span>
            <button
              type="button"
              className="cmt-confirm-yes"
              disabled={commentMutationId === item.id}
              onClick={() => void confirmDelete(item)}
            >
              {commentMutationId === item.id ? '…' : t.del}
            </button>
            <button type="button" onClick={() => setConfirmDeleteId(null)}>
              {t.cancel}
            </button>
          </div>
        )}

        {reportingId === item.id && (
          <form
            className="comment-report-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submitCommentReport(item);
            }}
          >
            <select value={reportReason} onChange={(event) => setReportReason(event.target.value)} aria-label={t.report}>
              {t.reportReasons.map(([reason, label]) => <option value={reason} key={reason}>{label}</option>)}
            </select>
            <textarea
              value={reportNote}
              maxLength={500}
              onChange={(event) => setReportNote(event.target.value)}
              placeholder={lang === 'am' ? 'ተጨማሪ ዝርዝር (አማራጭ)' : 'Add context (optional)'}
              aria-label={lang === 'am' ? 'ተጨማሪ ዝርዝር' : 'Additional context'}
            />
            <div className="comment-edit-actions">
              <button type="button" className="comment-edit-cancel" disabled={reporting} onClick={() => setReportingId(null)}>
                {t.reportCancel}
              </button>
              <button type="submit" className="comment-edit-save" disabled={reporting}>
                {reporting ? '…' : t.sendReport}
              </button>
            </div>
          </form>
        )}
      </CommentRow>
    );
  };

  const contextLong = confession.content.length > 140;
  const replyName = replyTo ? `@${authorOf(replyTo)}` : '';

  return createPortal(
    <div
      className="sheet-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending && !recording) onClose();
      }}
    >
      <div className="sheet comment-sheet">
        <div className="sheet-grab" aria-hidden="true" />
        <header className="comment-head">
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.close}>
            <IconClose width={18} height={18} />
          </button>
          <div className="comment-head-text">
            <h2 className="comment-title">{t.title}</h2>
            <span className="comment-sub">{t.sub(items.length)}</span>
          </div>
          {items.length > 1 && (
            <span className="cmt-sort">
              <select value={sort} onChange={(e) => changeSort(e.target.value as ThreadSort)} aria-label={t.sortLabel}>
                <option value="relevant">{t.sortRelevant}</option>
                <option value="newest">{t.sortNewest}</option>
                <option value="oldest">{t.sortOldest}</option>
              </select>
              <IconChevron className="cmt-sort-chevron" width={14} height={14} />
            </span>
          )}
        </header>

        <div className="sheet-body comment-body" ref={listRef}>
          <section className="comment-post-pin" aria-label={num}>
            <div className="comment-post-meta">
              <span className="card-num">{num}</span>
              <span className="meta-sep" aria-hidden="true">·</span>
              <span>{lang === 'am' ? confession.categoryAm : confession.category}</span>
              <span className="meta-sep" aria-hidden="true">·</span>
              <span>{confession.createdAt}</span>
            </div>
            <p className="comment-post-excerpt" data-expanded={contextExpanded}>
              {confession.content}
            </p>
            {contextLong && (
              <button
                type="button"
                className="comment-post-toggle"
                onClick={() => setContextExpanded((prev) => !prev)}
              >
                {contextExpanded ? t.readLess : t.readFull}
              </button>
            )}
          </section>

          {loading && [0, 1, 2].map((i) => (
            <div className="cmt-skel" key={i} aria-hidden="true">
              <span className="cmt-skel-avatar" />
              <span className="cmt-skel-lines">
                <span className="cmt-skel-bubble" />
                <span className="cmt-skel-meta" />
              </span>
            </div>
          ))}

          {!loading && items.length === 0 && (
            <div className="comment-empty">
              <span className="comment-empty-mark">“</span>
              <strong>{t.emptyTitle}</strong>
              <p>{t.empty}</p>
            </div>
          )}

          {!loading && threads.slice(0, shown).map(({ comment, replies }) => {
            const open = expanded[comment.id] === true;
            const { shown, hidden } = foldReplies(replies, open);
            return (
              <div className="cmt-thread" key={comment.id}>
                {renderRow(comment, false)}
                {replies.length > 0 && (
                  <div className="cmt-replies">
                    {shown.map((reply) => renderRow(reply, true))}
                    {hidden > 0 && (
                      <button
                        type="button"
                        className="cmt-view-more"
                        onClick={() => setExpanded((prev) => ({ ...prev, [comment.id]: true }))}
                      >
                        {t.viewMore(hidden)}
                      </button>
                    )}
                    {open && replies.length > REPLIES_SHOWN && (
                      <button
                        type="button"
                        className="cmt-view-more"
                        onClick={() => setExpanded((prev) => ({ ...prev, [comment.id]: false }))}
                      >
                        {t.hideReplies}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {!loading && threads.length > shown && (
            <button
              type="button"
              className="cmt-more-threads"
              onClick={() => setShown((n) => n + THREADS_SHOWN)}
            >
              {t.moreComments}
            </button>
          )}
        </div>

        <footer className="comment-foot">
          {note && <span className="comment-note" role="status">{note}</span>}

          {replyTo && (
            <div className="cmt-replying">
              <span className="cmt-replying-text">{t.replyingTo(replyName)}</span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label={t.cancelReply}>
                <IconClose width={14} height={14} />
              </button>
            </div>
          )}

          {!draft && !photo && !voice && !recording && !replyTo && (
            <div className="comment-starters" role="group" aria-label={t.startersLabel}>
              {STARTERS[lang].map((phrase) => (
                <button
                  type="button"
                  key={phrase}
                  className="comment-starter-btn"
                  onClick={() => applyStarter(phrase)}
                >
                  {phrase}
                </button>
              ))}
            </div>
          )}

          {(canChooseName || draft.length > 0) && (
            <div className="comment-foot-row">
              {canChooseName && (
                <div className="cmt-as" role="group" aria-label={t.commentAs}>
                  <span className="cmt-as-label">{t.commentAs}</span>
                  <button
                    type="button"
                    className="who-option"
                    aria-pressed={asConfessor}
                    onClick={() => setAsConfessor(true)}
                  >
                    <UserAvatar look={confessorPersona.look} size="xs" badge="author" />
                    <span className="who-label">{confessorName}</span>
                    <span className="cmt-badge">{t.author}</span>
                  </button>
                  <button
                    type="button"
                    className="who-option"
                    aria-pressed={!asConfessor}
                    onClick={() => setAsConfessor(false)}
                  >
                    <UserAvatar look={youLook} size="xs" />
                    <span className="who-label">{youName}</span>
                  </button>
                </div>
              )}

              {draft.length > 0 && (
                <span className="comment-char-count" data-limit={draft.length >= COMMENT_MAX - 40}>
                  {draft.length} / {COMMENT_MAX}
                </span>
              )}
            </div>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void pickPhoto(file);
            }}
          />

          {(photo || voice || recording) && (
            <div className="comment-attach-preview">
              {photo && (
                <span className="comment-thumb">
                  <img src={photo} alt={t.photoAlt} />
                  <button type="button" onClick={() => setPhoto(null)} aria-label={t.remove}>
                    <IconClose width={12} height={12} />
                  </button>
                </span>
              )}
              {voice && (
                <span className="comment-voice-chip">
                  <IconPlay width={12} height={12} />
                  <span>{clock(voice.seconds)}</span>
                  <button type="button" onClick={() => setVoice(null)} aria-label={t.remove}>
                    <IconClose width={12} height={12} />
                  </button>
                </span>
              )}
              {recording && (
                <span className="comment-recording">
                  <span className="comment-rec-dot" aria-hidden="true" />
                  <span>{t.recording} · {clock(recordSeconds)} / 1:00</span>
                </span>
              )}
            </div>
          )}

          <div className="comment-input">
            {!canChooseName && <UserAvatar look={youLook} size="xs" className="cmt-input-avatar" />}
            <button
              className="comment-attach-btn"
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label={t.addPhoto}
            >
              <IconCamera width={18} height={18} />
            </button>
            {!micUnavailable && (
              <button
                className={recording ? 'comment-attach-btn is-recording' : 'comment-attach-btn'}
                type="button"
                onClick={() => void toggleRecording()}
                aria-pressed={recording}
                aria-label={recording ? t.stop : t.record}
              >
                <IconMic width={18} height={18} />
              </button>
            )}
            <textarea
              ref={textareaRef}
              rows={1}
              maxLength={COMMENT_MAX}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={replyTo ? t.writeReply : t.writeComment}
              aria-label={replyTo ? t.writeReply : t.writeComment}
            />
            <button
              type="button"
              className="comment-send"
              onClick={() => void send()}
              disabled={(!draft.trim() && !photo && !voice) || sending}
              aria-label={t.send}
            >
              {sending ? <span className="spinner" /> : <IconSend width={16} height={16} />}
            </button>
          </div>
        </footer>
      </div>

      {lightboxUrl && (
        <div
          className="comment-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t.photoAlt}
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            className="comment-lightbox-close"
            onClick={() => setLightboxUrl(null)}
            aria-label={t.close}
          >
            <IconClose width={20} height={20} />
          </button>
          <img
            src={lightboxUrl}
            alt={t.photoAlt}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>,
    document.body,
  );
}
