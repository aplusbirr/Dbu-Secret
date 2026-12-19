import { useEffect, useState } from 'react';
import { categories, categoryBySlug, type Confession } from '../data';
import { ensureAlias, readComments, readOwnConfessions, removeOwnConfession, updateOwnConfession, type OwnConfession } from '../storage';
import { ensureAvatarLook, resolveThreadPersonas } from '../avatar';
import { haptic, tgUser, useTelegramBack } from '../telegram';
import { IconClose, IconComment, IconPencil } from './Icons';
import { CommentsSheet } from './CommentsSheet';
import { deleteConfession, editConfession, failureNote, fetchMyConfessionStatuses } from '../api';
import { confessionRefusals } from '../commentRefusals';
import { usesDeviceComments } from '../commentThread';
import { commentCountsFrom, mergeServerStatuses } from '../ownStatus';

interface Props {
  lang: 'en' | 'am';
  onClose: () => void;
  onCompose: () => void;
}

function relTime(value: string, am: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return am ? 'አሁን' : 'just now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return date.toLocaleDateString(am ? 'am-ET' : 'en-GB', { day: 'numeric', month: 'short' });
}

function numberOf(post: OwnConfession): string {
  return post.number > 0 ? `#${post.number}` : '—';
}

export function MyConfessions({ lang, onClose, onCompose }: Props) {
  const [posts, setPosts] = useState<OwnConfession[]>(() => readOwnConfessions());
  const [open, setOpen] = useState<OwnConfession | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [youName] = useState(() => ensureAlias());
  const [youLook] = useState(() => ensureAvatarLook(tgUser?.id ? String(tgUser.id) : youName));

  useTelegramBack(!open, onClose);

  // Posts an admin has approved (or rejected) since this device last looked: bring their status and number up to date.
  useEffect(() => {
    let active = true;
    void fetchMyConfessionStatuses().then((server) => {
      if (!active || server.length === 0) return;
      // The server's comment counts; a count the comments sheet reported this visit is newer and stays.
      const fromServer = commentCountsFrom(server);
      setCounts((prev) => ({ ...fromServer, ...prev }));
      const changes = mergeServerStatuses(readOwnConfessions(), server);
      if (changes.length === 0) return;
      for (const { id, patch } of changes) updateOwnConfession(id, patch);
      setPosts(readOwnConfessions());
    });
    return () => {
      active = false;
    };
  }, []);

  const t = lang === 'am'
    ? {
        title: 'የእኔ ምስጢሮች',
        sub: (n: number) => `${n} በዚህ መሣሪያ ተልኳል · ሁኔታና አስተያየቶች`,
        close: 'ዘጋ',
        empty: 'እስካሁን ምስጢር አልላኩም',
        emptyHint: 'የላኩት ምስጢር ከህትመት ሁኔታውና ከአስተያየቶቹ ጋር በዚህ ይታያል።',
        compose: 'ምስጢር ጻፍ',
        pending: 'በግምገማ ላይ',
        published: 'ታትሟል',
        rejected: 'አልታተመም',
        edit: 'አርትዕ',
        save: 'አስቀምጥ',
        cancel: 'ተው',
        delete: 'ሰርዝ',
        confirmDelete: 'ይህን ምስጢር ሰርዝ? ከሁሉም ሰው ዜና ይወገዳል።',
        updateFailed: 'ማስተካከሉ አልተሳካም። እንደገና ይሞክሩ።',
        deleteFailed: 'መሰረዙ አልተሳካም። እንደገና ይሞክሩ።',
        attachment: '📎 ፎቶ/ቪዲዮ ተያይዟል',
        comments: (n: number) => (n === 0 ? 'አስተያየት የለም' : `${n} አስተያየቶች`),
        open: 'አስተያየቶችን ክፈት',
        mine: 'እርስዎ',
        noComments: 'እስካሁን አስተያየት የለም። የመጀመሪያውን ይስጡ።',
      }
    : {
        title: 'My confessions',
        sub: (n: number) => `${n} sent from this device · status and comments`,
        close: 'Close',
        empty: 'You have not sent a confession yet',
        emptyHint: 'Anything you publish appears here with its status and comments.',
        compose: 'Write a confession',
        pending: 'In review',
        published: 'Published',
        rejected: 'Not published',
        edit: 'Edit',
        save: 'Save changes',
        cancel: 'Cancel',
        delete: 'Delete',
        confirmDelete: 'Delete this confession? It will be removed from the app for everyone.',
        updateFailed: 'Could not update the confession. Try again.',
        deleteFailed: 'Could not delete the confession. Try again.',
        attachment: '📎 Photo/video attached',
        comments: (n: number) => (n === 0 ? 'No comments' : n === 1 ? '1 comment' : `${n} comments`),
        open: 'Open comments',
        mine: 'You',
        noComments: 'No comments yet. Be the first to reply.',
      };

  const statusLabel = (status: OwnConfession['status']) => t[status];
  // A real post's comments live on the server; only demo posts keep theirs on this device.
  const localComments = (id: string) => (usesDeviceComments(id) ? readComments(id) : []);

  const startEditing = (post: OwnConfession) => {
    setEditingId(post.id);
    setEditContent(post.content);
    setEditCategory(post.categorySlug);
    setDeleteId(null);
    setError(null);
  };

  const saveEdit = async (post: OwnConfession) => {
    if (busyId || !editingId || editingId !== post.id) return;
    setBusyId(post.id);
    setError(null);
    const category = categories.find((item) => item.slug === editCategory);
    try {
      await editConfession(post.id, { content: editContent.trim(), categorySlug: editCategory });
      updateOwnConfession(post.id, {
        content: editContent.trim(),
        category: category?.en ?? 'Other',
        categoryAm: category?.am ?? 'ሌላ',
        categorySlug: editCategory,
      });
      setPosts(readOwnConfessions());
      setEditingId(null);
    } catch (cause) {
      // The server's reason, in the reader's language where the app knows it.
      setError(failureNote(cause, t.updateFailed, confessionRefusals(lang)));
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async (post: OwnConfession) => {
    if (busyId || deleteId !== post.id) return;
    setBusyId(post.id);
    setError(null);
    try {
      await deleteConfession(post.id);
      removeOwnConfession(post.id);
      setPosts(readOwnConfessions());
      setDeleteId(null);
      if (editingId === post.id) setEditingId(null);
    } catch (cause) {
      setError(failureNote(cause, t.deleteFailed, confessionRefusals(lang)));
    } finally {
      setBusyId(null);
    }
  };

  const confessionFor = (post: OwnConfession): Confession => ({
    id: post.id,
    number: post.number,
    content: post.content,
    category: post.category,
    categoryAm: post.categoryAm,
    createdAt: post.createdAt,
    reactions: { like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0, middle: 0, angry: 0, wow: 0, clap: 0, fire: 0 },
    comments: counts[post.id] ?? localComments(post.id).length,
  });

  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label={t.title}>
      <div className="sheet my-sheet">
        <header className="my-head">
          <div>
            <h2>{t.title}</h2>
            <p>{t.sub(posts.length)}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label={t.close}>
            <IconClose width={18} height={18} />
          </button>
        </header>

        <div className="sheet-body my-body">
          {posts.length === 0 ? (
            <div className="my-empty">
              <span className="my-empty-icon" aria-hidden="true">
                <IconPencil width={22} height={22} />
              </span>
              <strong>{t.empty}</strong>
              <p>{t.emptyHint}</p>
              <button
                className="my-compose"
                onClick={() => {
                  haptic('tap');
                  onCompose();
                }}
              >
                {t.compose}
              </button>
            </div>
          ) : (
            posts.map((post) => {
              const cat = categoryBySlug(post.categorySlug ?? '');
              const comments = localComments(post.id);
              const total = counts[post.id] ?? comments.length;
              return (
                <article className="my-post" key={post.id}>
                  <div className="my-post-top">
                    <span className="my-num">{numberOf(post)}</span>
                    <span className="my-status" data-status={post.status}>
                      {statusLabel(post.status)}
                    </span>
                    <span className="my-time">{relTime(post.createdAt, lang === 'am')}</span>
                  </div>
                  {editingId !== post.id && (
                    <p className="my-text">
                      {post.content || (post.hasMedia ? t.attachment : '')}
                    </p>
                  )}
                  {editingId === post.id && (
                    <div className="my-edit-form">
                      <textarea
                        value={editContent}
                        maxLength={10000}
                        onChange={(event) => setEditContent(event.target.value)}
                        aria-label={lang === 'am' ? 'የምስጢሩ ጽሑፍ' : 'Confession text'}
                      />
                      <select
                        value={editCategory ?? ''}
                        onChange={(event) => setEditCategory(event.target.value || null)}
                        aria-label={lang === 'am' ? 'ምድብ' : 'Category'}
                      >
                        <option value="">{lang === 'am' ? 'ሌላ' : 'Other'}</option>
                        {categories.map((item) => (
                          <option key={item.slug} value={item.slug}>{lang === 'am' ? item.am : item.en}</option>
                        ))}
                      </select>
                      <div className="my-edit-actions">
                        <button type="button" className="my-open" disabled={busyId === post.id} onClick={() => void saveEdit(post)}>
                          {busyId === post.id ? '…' : t.save}
                        </button>
                        <button type="button" className="my-open" disabled={busyId === post.id} onClick={() => setEditingId(null)}>
                          {t.cancel}
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="my-meta">
                    <span className="my-cat">
                      {cat ? (lang === 'am' ? cat.am : cat.en) : lang === 'am' ? post.categoryAm : post.category}
                    </span>
                    <span className="my-count">
                      <IconComment width={14} height={14} />
                      {t.comments(total)}
                    </span>
                  </div>

                  {/* A real post's count shows above; this lists its last comments only where this device keeps them (demo posts). */}
                  {(comments.length > 0 || total === 0) && (
                    <div className="my-comments">
                      {comments.length === 0 ? (
                        <p className="my-none">{t.noComments}</p>
                      ) : (
                        (() => {
                          const map = resolveThreadPersonas(post.id, comments, youName, youLook);
                          return comments.slice(-2).map((item) => (
                            <p className="my-comment" key={item.id}>
                              <strong>{map.get(item.id)?.name ?? (item.asConfessor ? t.mine : 'Anonymous')}</strong>
                              <span>{item.content || (item.media?.kind === 'photo' ? (lang === 'am' ? 'ፎቶ' : 'Photo') : item.media?.kind === 'voice' ? (lang === 'am' ? 'ድምጽ' : 'Voice') : '')}</span>
                            </p>
                          ));
                        })()
                      )}
                    </div>
                  )}

                  <div className="my-post-actions">
                    {/* A post can be deleted while waiting or live, but edited only before anyone has seen it. */}
                    {!post.id.startsWith('local-') && (post.status === 'pending' || post.status === 'published') && (
                      <>
                        {post.status === 'pending' && (
                          <button type="button" className="my-open" onClick={() => startEditing(post)}>{t.edit}</button>
                        )}
                        {deleteId === post.id ? (
                          <div className="my-delete-confirm">
                            <span>{t.confirmDelete}</span>
                            <button type="button" className="my-open" disabled={busyId === post.id} onClick={() => void confirmDelete(post)}>
                              {busyId === post.id ? '…' : t.delete}
                            </button>
                            <button type="button" className="my-open" onClick={() => setDeleteId(null)}>{t.cancel}</button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="my-open my-open-danger"
                            onClick={() => {
                              setDeleteId(post.id);
                              setEditingId(null);
                              setError(null);
                            }}
                          >
                            {t.delete}
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      className="my-open"
                      onClick={() => {
                        haptic('tap');
                        setOpen(post);
                      }}
                    >
                      {t.open}
                    </button>
                  </div>
                </article>
              );
            })
          )}
          {error && <p className="my-error" role="alert">{error}</p>}
        </div>
      </div>

      {open && (
        <CommentsSheet
          confession={confessionFor(open)}
          lang={lang}
          onClose={() => setOpen(null)}
          onCount={(count) => setCounts((prev) => ({ ...prev, [open.id]: count }))}
        />
      )}
    </div>
  );
}
