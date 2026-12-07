import { useState, type ReactNode } from 'react';
import type { AvatarLook } from '../avatar';
import { IconHeartFilled, IconThumbsDown, IconThumbsUp } from './Icons';
import { UserAvatar } from './UserAvatar';

/** Text longer than this folds behind "See more" (the bubble also clamps to six lines). */
const FOLD_AFTER = 320;
const FOLD_LINES = 6;

const LABELS = {
  en: { like: 'Like', liked: 'Liked', dislike: 'Dislike', disliked: 'Disliked', reply: 'Reply', seeMore: 'See more', author: 'Author', you: 'You' },
  am: { like: 'ውደድ', liked: 'ተወዷል', dislike: 'አልወደድኩም', disliked: 'አልተወደደም', reply: 'መልስ', seeMore: 'ተጨማሪ አሳይ', author: 'ጸሐፊ', you: 'እርስዎ' },
} as const;

export interface CommentRowProps {
  id: string;
  lang: 'en' | 'am';
  /** The name shown for the writer: their thread persona, or the Author name. */
  name: string;
  look: AvatarLook;
  role: 'author' | 'you' | null;
  /** "@name" of the comment a reply answers, shown at the start of its text. */
  mention: string | null;
  text: string;
  /** Short display time ("2h"). */
  time: string;
  likes: number;
  liked: boolean;
  dislikes?: number;
  disliked?: boolean;
  nested: boolean;
  /** The comment a link opened, marked for a moment. */
  highlighted: boolean;
  canReply: boolean;
  onLike: () => void;
  onDislike?: () => void;
  onReply: () => void;
  /** The "···" menu (Edit, Delete or Report). */
  actions?: ReactNode;
  /** Media, the edit box or the report form, under the bubble. */
  children?: ReactNode;
}

/** One comment, Facebook style: the name and text in a rounded bubble, then time, Like and Reply. */
export function CommentRow(props: CommentRowProps) {
  const { id, lang, name, look, role, mention, text, time, likes, liked, dislikes = 0, disliked = false, nested, highlighted, canReply } = props;
  const t = LABELS[lang];
  const [expanded, setExpanded] = useState(false);
  const long = text.length > FOLD_AFTER || text.split('\n').length > FOLD_LINES;
  const folded = long && !expanded;

  return (
    <article
      className="cmt"
      id={`comment-${id}`}
      data-nested={nested || undefined}
      data-highlighted={highlighted || undefined}
    >
      <UserAvatar look={look} size={nested ? 'sm' : 'md'} badge={role === 'author' ? 'author' : undefined} className="cmt-avatar" />
      <div className="cmt-main">
        <div className="cmt-bubble-wrap">
          <div className="cmt-bubble" data-author={role === 'author' || undefined}>
            <span className="cmt-name">
              <span className="cmt-name-text">{name}</span>
              {role === 'author' && <span className="cmt-badge">{t.author}</span>}
              {role === 'you' && <span className="cmt-badge cmt-badge-you">{t.you}</span>}
            </span>
            {(text || mention) && (
              <p className="cmt-text" data-folded={folded || undefined}>
                {mention && <span className="cmt-mention">{mention}</span>}
                {mention && text ? ' ' : ''}
                {text}
              </p>
            )}
            {folded && (
              <button type="button" className="cmt-more" onClick={() => setExpanded(true)}>
                {t.seeMore}
              </button>
            )}
          </div>
          {likes > 0 && (
            <span className="cmt-like-count" aria-hidden="true">
              <IconHeartFilled width={11} height={11} />
              <span>{likes}</span>
            </span>
          )}
        </div>
        {props.children}
        <div className="cmt-actions">
          <span className="cmt-time">{time}</span>
          <button
            type="button"
            className="cmt-action cmt-vote-btn"
            data-liked={liked || undefined}
            aria-pressed={liked}
            aria-label={likes > 0 ? `${liked ? t.liked : t.like} · ${likes}` : undefined}
            onClick={props.onLike}
          >
            <IconThumbsUp width={13} height={13} />
            <span>{liked ? t.liked : t.like}</span>
          </button>
          <button
            type="button"
            className="cmt-action cmt-vote-btn"
            data-disliked={disliked || undefined}
            aria-pressed={disliked}
            aria-label={dislikes > 0 ? `${disliked ? t.disliked : t.dislike} · ${dislikes}` : undefined}
            onClick={props.onDislike}
          >
            <IconThumbsDown width={13} height={13} />
            <span>{disliked ? t.disliked : t.dislike}</span>
            {dislikes > 0 && <span className="cmt-vote-count">{dislikes}</span>}
          </button>
          {canReply && (
            <button type="button" className="cmt-action" onClick={props.onReply}>
              {t.reply}
            </button>
          )}
          {props.actions}
        </div>
      </div>
    </article>
  );
}
