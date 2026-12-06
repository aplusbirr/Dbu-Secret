import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CommentItem, Confession } from '../data';
import { deleteRemoteComment, demoThread, editComment, loadComments, postComment, reportComment } from '../api';
import {
  appendComment,
  deleteComment,
  ensureAlias,
  readCommentLikes,
  readComments,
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
  IconCamera,
  IconCheck,
  IconClose,
  IconHeart,
  IconHeartFilled,
  IconMic,
  IconPencil,
  IconPlay,
  IconReply,
  IconSend,
  IconTrash,
} from './Icons';
import { UserAvatar } from './UserAvatar';
import { haptic, inTelegram, tgUser, useTelegramBack } from '../telegram';

const MAX_COMMENT = 600;

type ThreadSort = 'top' | 'newest' | 'oldest';

async function compressPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const max = 1080;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no-canvas');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.72);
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

export function CommentsSheet({ confession, lang, onClose, onCount }: Props) {
  const [items, setItems] = useState<CommentItem[]>([]);
  const [source, setSource] = useState<'live' | 'local'>('live');
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<ThreadSort>('oldest');
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>(() => readCommentLikes());
  const [contextExpanded, setContextExpanded] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [asConfessor, setAsConfessor] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [voice, setVoice] = useState<{ url: string; seconds: number } | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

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

  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);

  const demo = confession.id.startsWith('demo-');
  const num = confession.number > 0 ? `#${String(confession.number).padStart(4, '0')}` : lang === 'am' ? 'በግምገማ ላይ' : 'In review';
  const [youName] = useState(() => ensureAlias());
  const [youLook, setYouLook] = useState<AvatarLook>(() =>
    ensureAvatarLook(tgUser?.id ? String(tgUser.id) : youName),
  );
  useEffect(() => subscribeAvatarLook(setYouLook), []);
  const confessorPersona = useMemo(() => confessionAuthorPersona(confession.id), [confession.id]);
  const confessorName = confessorPersona.name;

  const t = lang === 'am'
    ? {
        title: 'አስተያየቶች',
        sub: (n: number) => `${n} ምላሾች · ስም-አልባ ውይይት`,
        emptyTitle: 'እስካሁን አስተያየት የለም',
        empty: 'መጀመሪያውን ምላሽ ይስጡ። ማንነትዎ አይታወቅም።',
        placeholder: 'አስተያየትዎን ይጻፉ…',
        send: 'ላክ',
        failed: 'አልተላከም። እንደገና ይሞክሩ።',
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
        local: 'በዚህ መሣሪያ ላይ ተቀምጧል',
        reply: 'መልስ',
        replying: 'ለ',
        cancelReply: 'ሰርዝ',
        confessor: 'ጸሐፊ',
        anon: 'ስም-የለሽ',
        author: 'ጸሐፊው',
        you: 'እርስዎ',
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
        sortTop: 'ተወዳጅ',
        sortNewest: 'አዲስ',
        sortOldest: 'ቀደምት',
        like: 'ወደድኩት',
        edit: 'አርትዕ',
        save: 'አስቀምጥ',
        cancel: 'ተው',
        del: 'አጥፋ',
        delConfirm: 'ይጥፋ?',
        readFull: 'ሙሉውን አሳይ',
        readLess: 'አሳንስ',
        startersLabel: 'ፈጣን ምላሾች',
      }
    : {
        title: 'Comments',
        sub: (n: number) => `${n} ${n === 1 ? 'reply' : 'replies'} · anonymous thread`,
        emptyTitle: 'No comments yet',
        empty: 'Start the conversation. Nobody sees who you are.',
        placeholder: 'Write a thoughtful reply, no names…',
        send: 'Send',
        failed: 'Could not send. Try again.',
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
        local: 'Saved on this device',
        reply: 'Reply',
        replying: 'Replying to',
        cancelReply: 'Cancel',
        confessor: 'confessor',
        anon: 'Anonymous',
        author: 'Author',
        you: 'You',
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
        sortTop: 'Top',
        sortNewest: 'Newest',
        sortOldest: 'Oldest',
        like: 'Helpful',
        edit: 'Edit',
        save: 'Save',
        cancel: 'Cancel',
        del: 'Delete',
        delConfirm: 'Delete?',
        readFull: 'Show full post',
        readLess: 'Collapse',
        startersLabel: 'Quick starters',
      };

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

  const likeCountOf = (item: CommentItem) => (item.likes ?? 0) + (likedMap[item.id] ? 1 : 0);

  const roots = useMemo(() => {
    const base = items.filter((item) => !item.parentId || !items.some((p) => p.id === item.parentId));
    if (sort === 'newest') return [...base].reverse();
    if (sort === 'top') {
      return [...base].sort((a, b) => ((b.likes ?? 0) + (likedMap[b.id] ? 1 : 0)) - ((a.likes ?? 0) + (likedMap[a.id] ? 1 : 0)));
    }
    return base;
  }, [items, sort, likedMap]);

  const repliesOf = (id: string) => items.filter((item) => item.parentId === id);

  useEffect(() => {
    let alive = true;
    const local = readComments(confession.id);

    if (demo) {
      setItems([...demoThread(confession.id), ...local]);
      setSource('local');
      setLoading(false);
      return;
    }

    loadComments(confession.id)
      .then((live) => {
        if (!alive) return;
        setItems([...live, ...local]);
        setSource('live');
      })
      .catch(() => {
        if (!alive) return;
        setItems([...(inTelegram ? [] : demoThread(confession.id)), ...local]);
        setSource(inTelegram ? 'live' : 'local');
        if (inTelegram) setNote(t.loadFailed);
      })
      .finally(() => alive && setLoading(false));

    return () => {
      alive = false;
    };
  }, [confession.id, demo, lang]);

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

  const startReply = (item: CommentItem) => {
    setReplyTo(item);
    setAsConfessor(false);
    setConfirmDeleteId(null);
    haptic('tap');
    textareaRef.current?.focus();
  };

  const toggleLike = (item: CommentItem) => {
    const next = toggleCommentLike(item.id);
    setLikedMap((prev) => ({ ...prev, [item.id]: next }));
    haptic(next ? 'success' : 'tap');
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
      setItems((prev) => prev.map((c) => (c.id === item.id ? { ...c, content: nextContent } : c)));
      setEditingId(null);
      setEditDraft('');
      haptic('success');
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : t.failed);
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
      const next = items.filter((c) => c.id !== item.id && c.parentId !== item.id);
      setItems(next);
      onCount(next.length);
      setConfirmDeleteId(null);
      if (replyTo?.id === item.id) setReplyTo(null);
      haptic('tap');
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : t.failed);
      haptic('error');
    } finally {
      setCommentMutationId(null);
    }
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
      setNote(cause instanceof Error ? cause.message : t.failed);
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
      setNote(t.micDenied);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        const seconds = Math.max(1, Math.round((Date.now() - startedRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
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
      setNote(t.micDenied);
      haptic('error');
    }
  };

  useEffect(() => () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const send = async () => {
    const content = draft.trim();
    const media = photo
      ? ({ kind: 'photo', url: photo } as const)
      : voice
        ? ({ kind: 'voice', url: voice.url, duration: voice.seconds } as const)
        : undefined;
    if ((!content && !media) || sending || content.length > MAX_COMMENT) return;
    setSending(true);
    setNote(null);
    const parent = replyTo;
    const identity = {
      asConfessor,
      replyTo: parent ? authorOf(parent) : undefined,
      parentId: parent ? parent.id : undefined,
    };

    const optimistic: CommentItem = {
      id: `local-${Date.now()}`,
      content,
      createdAt: lang === 'am' ? 'አሁን' : 'just now',
      mine: !asConfessor,
      isLocal: true,
      likes: 0,
      media,
      ...identity,
    };

    try {
      if (source === 'local' || media) throw new Error('local');
      const saved = await postComment(confession.id, content);
      const next = [...items, { ...saved, mine: true, likes: 0 }];
      setItems(next);
      onCount(next.length);
      haptic('success');
    } catch {
      appendComment(confession.id, {
        id: optimistic.id,
        content,
        createdAt: new Date().toISOString(),
        replyTo: identity.replyTo,
        parentId: identity.parentId,
        asConfessor: identity.asConfessor,
        media,
      });
      const next = [...items, optimistic];
      setItems(next);
      onCount(next.length);
      setNote(t.local);
      haptic('tap');
    } finally {
      setDraft('');
      setPhoto(null);
      setVoice(null);
      setReplyTo(null);
      setSending(false);
      window.setTimeout(() => {
        if (!parent && sort !== 'newest') {
          listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
        }
      }, 40);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lightboxUrl) setLightboxUrl(null);
      else if (editingId) setEditingId(null);
      else if (confirmDeleteId) setConfirmDeleteId(null);
      else if (!sending) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightboxUrl, editingId, confirmDeleteId, sending, onClose]);

  useTelegramBack(true, () => {
    if (lightboxUrl) setLightboxUrl(null);
    else if (editingId) setEditingId(null);
    else if (confirmDeleteId) setConfirmDeleteId(null);
    else if (!sending) onClose();
  });

  const applyStarter = (text: string) => {
    haptic('tap');
    setDraft(text);
    textareaRef.current?.focus();
  };

  const renderComment = (item: CommentItem, nested = false) => {
    const isConfessor = item.asConfessor === true;
    const isYou = !isConfessor && item.mine === true;
    const liked = Boolean(likedMap[item.id]);
    const likesTotal = likeCountOf(item);
    const editing = editingId === item.id;
    const deleting = confirmDeleteId === item.id;
    const canManage = item.isLocal === true || (source === 'live' && item.mine === true);

    const persona = personas.get(item.id) ?? (isConfessor ? confessorPersona : { name: authorOf(item), look: youLook });

    return (
      <div className={`comment${nested ? ' comment-nested' : ''}`} key={item.id} data-reply={nested || undefined}>
        <UserAvatar
          look={persona.look}
          size={nested ? 'sm' : 'md'}
          badge={isConfessor ? 'author' : undefined}
          className="comment-ua"
        />
        <div className="comment-main">
          <div className="comment-meta">
            <span className={isConfessor ? 'comment-who comment-who-confessor' : 'comment-who'}>
              {persona.name}
            </span>
            {isConfessor && <span className="comment-role">· {t.author}</span>}
            {isYou && !isConfessor && <span className="comment-role">· {t.you}</span>}
            <span className="comment-time">{humanTime(item.createdAt, lang === 'am')}</span>
          </div>

          {item.replyTo && !nested && (
            <span className="comment-replying">
              {t.replying} {(item.parentId && personas.get(item.parentId)?.name) || item.replyTo}
            </span>
          )}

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

          {editing ? (
            <div className="comment-edit-box">
              <textarea
                value={editDraft}
                maxLength={MAX_COMMENT}
                rows={2}
                autoFocus
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    commitEdit(item);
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
                  onClick={() => commitEdit(item)}
                >
                  <IconCheck width={13} height={13} />
                  <span>{t.save}</span>
                </button>
              </div>
            </div>
          ) : (
            item.content && <p className="comment-text">{item.content}</p>
          )}

          {!editing && (
            <div className="comment-actions">
              <button
                type="button"
                className="comment-act"
                data-liked={liked}
                aria-pressed={liked}
                aria-label={`${t.like} (${likesTotal})`}
                onClick={() => toggleLike(item)}
              >
                {liked ? <IconHeartFilled width={13} height={13} /> : <IconHeart width={13} height={13} />}
                <span>{likesTotal > 0 ? likesTotal : t.like}</span>
              </button>

              {source === 'local' && (
                <button type="button" className="comment-act" onClick={() => startReply(item)}>
                  <IconReply width={13} height={13} />
                  <span>{t.reply}</span>
                </button>
              )}

              {canManage && item.content && !deleting && (
                <button type="button" className="comment-act" onClick={() => beginEdit(item)} aria-label={t.edit}>
                  <IconPencil width={12} height={12} />
                  <span>{t.edit}</span>
                </button>
              )}

              {canManage && !deleting && (
                <button
                  type="button"
                  className="comment-act comment-act-danger"
                  disabled={commentMutationId === item.id}
                  onClick={() => {
                    haptic('tap');
                    setConfirmDeleteId(item.id);
                  }}
                  aria-label={t.del}
                >
                  <IconTrash width={12} height={12} />
                  <span>{t.del}</span>
                </button>
              )}

              {canManage && deleting && (
                <span className="comment-del-confirm">
                  <button
                    type="button"
                    className="comment-act comment-act-danger"
                    disabled={commentMutationId === item.id}
                    onClick={() => confirmDelete(item)}
                  >
                    {commentMutationId === item.id ? '…' : t.delConfirm}
                  </button>
                  <button type="button" className="comment-act" onClick={() => setConfirmDeleteId(null)}>
                    {t.cancel}
                  </button>
                </span>
              )}

              {source === 'live' && !item.isLocal && !item.mine && !reportedCommentIds[item.id] && (
                <button
                  type="button"
                  className="comment-act"
                  onClick={() => {
                    setReportingId(item.id);
                    setReportReason('other');
                    setReportNote('');
                    setNote(null);
                  }}
                >
                  {t.report}
                </button>
              )}
              {reportedCommentIds[item.id] && <span className="comment-role">{t.reportSent}</span>}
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
        </div>
      </div>
    );
  };

  const contextLong = confession.content.length > 140;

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
          <span className="comment-total">{items.length}</span>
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

          {items.length > 1 && (
            <div className="comment-thread-bar">
              <div className="sort" role="group" aria-label={t.title}>
                <button type="button" data-active={sort === 'oldest'} aria-pressed={sort === 'oldest'} onClick={() => setSort('oldest')}>
                  {t.sortOldest}
                </button>
                <button type="button" data-active={sort === 'top'} aria-pressed={sort === 'top'} onClick={() => setSort('top')}>
                  {t.sortTop}
                </button>
                <button type="button" data-active={sort === 'newest'} aria-pressed={sort === 'newest'} onClick={() => setSort('newest')}>
                  {t.sortNewest}
                </button>
              </div>
            </div>
          )}

          {loading && [0, 1, 2].map((i) => <div className="comment-skel" key={i} />)}

          {!loading && items.length === 0 && (
            <div className="comment-empty">
              <span className="comment-empty-mark">“</span>
              <strong>{t.emptyTitle}</strong>
              <p>{t.empty}</p>
            </div>
          )}

          {!loading && roots.map((root) => {
            const replies = repliesOf(root.id);
            return (
              <div className="comment-thread" key={root.id}>
                {renderComment(root)}
                {replies.length > 0 && (
                  <div className="comment-replies">
                    {replies.map((reply) => renderComment(reply, true))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <footer className="comment-foot">
          {note && <span className="comment-note" role="status">{note}</span>}

          {replyTo && (
            <div className="comment-context">
              <span className="comment-context-line" aria-hidden="true" />
              <span className="comment-context-text">
                {t.replying} <strong>{authorOf(replyTo)}</strong> · {replyTo.content.slice(0, 44)}
                {replyTo.content.length > 44 ? '…' : ''}
              </span>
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

          <div className="comment-foot-row">
            <div className="who-switch" role="group" aria-label={t.placeholder}>
              <button
                type="button"
                className="who-option"
                aria-pressed={!asConfessor}
                onClick={() => setAsConfessor(false)}
              >
                <UserAvatar look={youLook} size="xs" />
                <span className="who-label">{youName}</span>
              </button>
              {source === 'local' && (
                <button
                  type="button"
                  className="who-option"
                  aria-pressed={asConfessor}
                  onClick={() => setAsConfessor(true)}
                >
                  <UserAvatar look={confessorPersona.look} size="xs" badge="author" />
                  <span className="who-label">{confessorName}</span>
                </button>
              )}
            </div>

            {draft.length > 0 && (
              <span className="comment-char-count" data-limit={draft.length >= MAX_COMMENT - 40}>
                {draft.length} / {MAX_COMMENT}
              </span>
            )}
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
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
            <button
              className="comment-attach-btn"
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label={t.addPhoto}
            >
              <IconCamera width={18} height={18} />
            </button>
            <button
              className={recording ? 'comment-attach-btn is-recording' : 'comment-attach-btn'}
              type="button"
              onClick={() => void toggleRecording()}
              aria-pressed={recording}
              aria-label={recording ? t.stop : t.record}
            >
              <IconMic width={18} height={18} />
            </button>
            <textarea
              ref={textareaRef}
              rows={1}
              maxLength={MAX_COMMENT}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={replyTo ? `${t.replying} ${authorOf(replyTo)}…` : t.placeholder}
              aria-label={t.placeholder}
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
