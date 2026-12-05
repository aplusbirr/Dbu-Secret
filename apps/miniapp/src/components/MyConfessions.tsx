import { useState } from 'react';
import { categoryBySlug, type Confession } from '../data';
import { ensureAlias, readComments, readOwnConfessions, type OwnConfession } from '../storage';
import { ensureAvatarLook, resolveThreadPersonas } from '../avatar';
import { haptic, tgUser, useTelegramBack } from '../telegram';
import { IconClose, IconComment, IconPencil } from './Icons';
import { CommentsSheet } from './CommentsSheet';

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
  return post.number > 0 ? `#${String(post.number).padStart(4, '0')}` : '—';
}

export function MyConfessions({ lang, onClose, onCompose }: Props) {
  const [posts] = useState<OwnConfession[]>(() => readOwnConfessions());
  const [open, setOpen] = useState<OwnConfession | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [youName] = useState(() => ensureAlias());
  const [youLook] = useState(() => ensureAvatarLook(tgUser?.id ? String(tgUser.id) : youName));

  useTelegramBack(!open, onClose);

  const t = lang === 'am'
    ? {
        title: 'የእኔ ኑዛዜዎች',
        sub: (n: number) => `${n} በዚህ መሣሪያ ተልኳል · ሁኔታና አስተያየቶች`,
        close: 'ዘጋ',
        empty: 'እስካሁን ኑዛዜ አልላኩም',
        emptyHint: 'የላኩት ኑዛዜ ከሁኔታውና ከአስተያየቶቹ ጋር በዚህ ይታያል።',
        compose: 'ኑዛዜ ጻፍ',
        pending: 'በግምገማ ላይ',
        published: 'ታትሟል',
        rejected: 'አልታተመም',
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
        emptyHint: 'Anything you send appears here with its review status and comments.',
        compose: 'Write a confession',
        pending: 'In review',
        published: 'Published',
        rejected: 'Not published',
        comments: (n: number) => (n === 0 ? 'No comments' : n === 1 ? '1 comment' : `${n} comments`),
        open: 'Open comments',
        mine: 'You',
        noComments: 'No comments yet. Be the first to reply.',
      };

  const statusLabel = (status: OwnConfession['status']) => t[status];
  const localComments = (id: string) => readComments(id);

  const confessionFor = (post: OwnConfession): Confession => ({
    id: post.id,
    number: post.number,
    content: post.content,
    category: post.category,
    categoryAm: post.categoryAm,
    createdAt: post.createdAt,
    reactions: { like: 0, dislike: 0, haha: 0, sad: 0, cry: 0 },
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
                  <p className="my-text">
                    {post.content || (post.hasMedia
                      ? lang === 'am' ? '📎 ፎቶ/ቪዲዮ ተያይዟል · ግምገማ ላይ' : '📎 Photo/video attached · In review'
                      : '')}
                  </p>
                  <div className="my-meta">
                    <span className="my-cat">
                      {cat ? (lang === 'am' ? cat.am : cat.en) : lang === 'am' ? post.categoryAm : post.category}
                    </span>
                    <span className="my-count">
                      <IconComment width={14} height={14} />
                      {t.comments(total)}
                    </span>
                  </div>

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

                  <button
                    className="my-open"
                    onClick={() => {
                      haptic('tap');
                      setOpen(post);
                    }}
                  >
                    {t.open}
                  </button>
                </article>
              );
            })
          )}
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
