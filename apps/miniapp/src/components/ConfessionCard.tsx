import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CommentItem, Confession, ReactionKind } from '../data';
import { categories, demoComments } from '../data';
import { reactTo } from '../api';
import { usesDeviceComments } from '../commentThread';
import { CommentsSheet } from './CommentsSheet';
import { ConfessionMedia } from './ConfessionMedia';
import { CategoryIcon, IconBookmark, IconBookmarkFilled, IconChevron, IconComment, IconFemale, IconFlag, IconMale, IconShare } from './Icons';
import { ReactionBadge } from './Reactions';
import { playBurst } from '../reactions/burst';
import { loadAnimation, preloadReactions } from '../reactions/player';
import { createReactionSync } from '../reactions/sync';
import { ReportSheet } from './ReportSheet';
import { ShareSheet } from './ShareSheet';
import { UserAvatar } from './UserAvatar';
import { haptic, tgUser } from '../telegram';
import {
  confessionAuthorPersona,
  ensureAvatarLook,
  personaForSeed,
  resolveThreadPersonas,
  subscribeAvatarLook,
  type AvatarLook,
} from '../avatar';
import {
  ensureAlias,
  hasReportedConfession,
  isSavedId,
  localReactionCounts,
  readComments,
  readReaction,
  toggleSavedId,
  writeReaction,
} from '../storage';

interface Props {
  confession: Confession;
  lang: 'en' | 'am';
  unlimitedReactions?: boolean;
  onToast: (message: string) => void;
  onSavedChange?: () => void;
  anchorId?: string;
  highlighted?: boolean;
  highlightQuery?: string;
  /** Opens the comments at this comment (a reply notice's "View reply" link). */
  openCommentId?: string | null;
}

const REACTIONS: { kind: ReactionKind; label: string; labelAm: string }[] = [
  { kind: 'like', label: 'Like', labelAm: 'ወደድኩት' },
  { kind: 'love', label: 'Love', labelAm: 'በጣም ወደድኩት' },
  { kind: 'dislike', label: 'Dislike', labelAm: 'አልወደድኩትም' },
  { kind: 'haha', label: 'Haha', labelAm: 'አስቂኝ' },
  { kind: 'sad', label: 'Sad', labelAm: 'አሳዘነኝ' },
  { kind: 'cry', label: 'Cry', labelAm: 'አለቀስኩ' },
  { kind: 'vomit', label: 'Vomit', labelAm: 'ያስጠላል' },
  { kind: 'middle', label: 'Middle finger', labelAm: 'ያናድዳል' },
  { kind: 'angry', label: 'Angry', labelAm: 'ተናደድኩ' },
  { kind: 'wow', label: 'Wow', labelAm: 'አስደነቀኝ' },
  { kind: 'clap', label: 'Clap', labelAm: 'አጨበጨብኩ' },
  { kind: 'fire', label: 'Fire', labelAm: 'እሳት ነው' },
];

function renderHighlighted(text: string, query?: string) {
  const terms = (query ?? '')
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/^#/, ''))
    .filter((t) => t.length > 0);
  if (terms.length === 0) return text;
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(pattern);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark className="feed-match" key={idx}>
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export const ConfessionCard = memo(function ConfessionCard({ confession, lang, unlimitedReactions = false, onToast, onSavedChange, anchorId, highlighted, highlightQuery, openCommentId = null }: Props) {
  const [mine, setMine] = useState<ReactionKind | null>(() => readReaction(confession.id));
  const [counts, setCounts] = useState(() => localReactionCounts(confession.id, confession.reactions));
  const [saved, setSaved] = useState<boolean>(() => isSavedId(confession.id));
  const [reported, setReported] = useState<boolean>(() => hasReportedConfession(confession.id));
  const [comments, setComments] = useState(
    () => confession.comments + (usesDeviceComments(confession.id) ? readComments(confession.id).length : 0),
  );
  const [openComments, setOpenComments] = useState(false);
  /* The comment to scroll to when the comments open from a link; kept after the feed lets go of it. */
  const [sheetFocusId, setSheetFocusId] = useState<string | null>(null);
  useEffect(() => {
    if (!openCommentId) return;
    setSheetFocusId(openCommentId);
    setOpenComments(true);
  }, [openCommentId]);
  const [openReport, setOpenReport] = useState(false);
  const [openShare, setOpenShare] = useState(false);
  const [commentRev, setCommentRev] = useState(0);
  const [popping, setPopping] = useState<ReactionKind | null>(null);
  /* Counts the taps, so tapping again restarts the button's pop. */
  const [pops, setPops] = useState(0);
  const popTimer = useRef<number>();
  const [sync] = useState(() => createReactionSync<Awaited<ReturnType<typeof reactTo>>>());
  useEffect(() => {
    preloadReactions();
    return () => window.clearTimeout(popTimer.current);
  }, []);
  // The feed refreshes on its own; take its newer counts so a card on screen doesn't go stale.
  useEffect(() => {
    if (!confession.id.startsWith('demo-') && sync.canAdopt()) setCounts(confession.reactions);
  }, [confession.id, confession.reactions, sync]);
  const [youName] = useState(() => ensureAlias());
  const [youLook, setYouLook] = useState<AvatarLook>(() =>
    ensureAvatarLook(tgUser?.id ? String(tgUser.id) : youName),
  );
  useEffect(() => subscribeAvatarLook(setYouLook), []);

  // A real post's comments live on the server; only demo posts keep theirs on this device.
  const localComments = commentRev >= 0 && usesDeviceComments(confession.id) ? readComments(confession.id) : [];
  const thread = [...(demoComments[confession.id] ?? []), ...localComments];
  const ethiopic = /[\u1200-\u137F]/;
  const preferred = thread.filter((item) => ethiopic.test(item.content) === (lang === 'am'));
  const latest = (preferred.at(-1) ?? thread.at(-1)) as CommentItem | undefined;
  const threadPersonas = useMemo(
    () => resolveThreadPersonas(confession.id, thread, youName, youLook),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [confession.id, commentRev, youName, youLook],
  );
  const latestPersona = latest ? threadPersonas.get(latest.id) : undefined;
  const postAuthor = useMemo(
    () => confession.authorAlias
      ? personaForSeed(`username:${confession.authorAlias}`)
      : confession.id.startsWith('demo-local-')
        ? { name: youName, look: youLook }
        : confessionAuthorPersona(confession.id),
    [confession.id, confession.authorAlias, youName, youLook],
  );

  const toggle = async (kind: ReactionKind, button: HTMLButtonElement) => {
    if (unlimitedReactions) {
      setCounts((current) => ({ ...current, [kind]: current[kind] + 1 }));
      setMine(kind);
      writeReaction(confession.id, kind);
      setPopping(kind);
      setPops((count) => count + 1);
      window.clearTimeout(popTimer.current);
      popTimer.current = window.setTimeout(() => setPopping(null), 600);
      playBurst(button, kind);
      haptic('success');
      if (confession.id.startsWith('demo-')) return;
      try {
        const result = await sync.send(() => reactTo(confession.id, kind));
        if (result) setCounts(result.reactions);
      } catch {
        onToast(lang === 'am' ? 'በዚህ መሣሪያ ላይ ተቀምጧል' : 'Saved on this device');
      }
      return;
    }
    const previous = mine;
    const next = previous === kind ? null : kind;

    setCounts((current) => {
      const draft = { ...current };
      if (previous) draft[previous] = Math.max(0, draft[previous] - 1);
      if (next) draft[next] += 1;
      return draft;
    });
    setMine(next);
    writeReaction(confession.id, next);
    setPopping(kind);
    setPops((count) => count + 1);
    window.clearTimeout(popTimer.current);
    popTimer.current = window.setTimeout(() => setPopping(null), 600);
    // Taking a reaction back is quiet; only adding one gets the big animation.
    if (next) playBurst(button, next);
    haptic(next ? 'success' : 'tap');

    if (confession.id.startsWith('demo-')) return;

    try {
      const result = await sync.send(() => reactTo(confession.id, kind));
      if (!result) return;
      setCounts(result.reactions);
      setMine(result.active ? kind : null);
      writeReaction(confession.id, result.active ? kind : null);
    } catch {
      onToast(lang === 'am' ? 'በዚህ መሣሪያ ላይ ተቀምጧል' : 'Saved on this device');
    }
  };

  const toggleSave = () => {
    const next = toggleSavedId(confession.id);
    setSaved(next);
    haptic(next ? 'success' : 'tap');
    onSavedChange?.();
    onToast(
      next
        ? lang === 'am' ? 'ተቀምጧል' : 'Saved to your reading list'
        : lang === 'am' ? 'ከተቀመጡት ተወግዷል' : 'Removed from saved',
    );
  };

  const share = () => {
    haptic('tap');
    setOpenShare(true);
  };

  const slug = categories.find((c) => c.en === confession.category || c.am === confession.category)?.slug ?? 'other';
  const isLocalDraft = confession.id.startsWith('demo-local-');
  const readMins = confession.content.length > 480
    ? Math.max(1, Math.round(confession.content.trim().split(/\s+/).length / 200))
    : 0;

  return (
    <article
      className="card"
      id={anchorId}
      data-cat={slug}
      data-highlighted={highlighted || undefined}
    >
      <div className="card-top">
        <UserAvatar look={postAuthor.look} size="md" className="card-author-avatar" />
        <div className="card-ident">
          <span className="card-author">{postAuthor.name}</span>
          <span className="card-sub">
            <span className="card-num">#{confession.number}</span>
            <span className="meta-sep" aria-hidden="true">·</span>
            <span className="time">
              {confession.createdAt}
              {readMins > 0 && (lang === 'am' ? ` · ${readMins} ደቂቃ` : ` · ${readMins}m read`)}
            </span>
            {isLocalDraft && (
              <>
                <span className="meta-sep" aria-hidden="true">·</span>
                <span className="card-draft">{lang === 'am' ? 'በዚህ መሣሪያ' : 'Your draft'}</span>
              </>
            )}
          </span>
        </div>
        <span className="card-tags">
          <span className="card-cat" data-cat={slug}>
            <CategoryIcon slug={slug} width={13} height={13} />
            <span>{lang === 'am' ? confession.categoryAm : confession.category}</span>
          </span>
        </span>
      </div>

      <div>
        <p className="card-body">
          {confession.content
            ? renderHighlighted(confession.content, highlightQuery)
            : lang === 'am' ? '📎 የፎቶ/ቪዲዮ ልጥፍ' : '📎 Photo or video confession'}
        </p>
      </div>

      {confession.media && (
        <ConfessionMedia
          key={confession.media.url}
          media={confession.media}
          description={`Attachment for confession #${confession.number}`}
          lang={lang}
        />
      )}

      {latest && (
        <button
          type="button"
          className="card-latest"
          onClick={() => {
            haptic('tap');
            setOpenComments(true);
          }}
          aria-label={lang === 'am' ? 'አስተያየቶችን ክፈት' : 'Open the comments'}
        >
          {latestPersona ? (
            <UserAvatar
              look={latestPersona.look}
              size="xs"
              badge={latest.asConfessor ? 'author' : undefined}
              className="card-latest-avatar"
            />
          ) : (
            <span className="card-latest-icon" aria-hidden="true">
              <IconComment width={14} height={14} />
            </span>
          )}
          <span className="card-latest-body">
            <small>
              {latestPersona?.name ?? (lang === 'am' ? 'ስም-የለሽ' : 'Anonymous')}
              {latest.asConfessor ? ` · ${lang === 'am' ? 'ጸሐፊው' : 'Author'}` : latest.mine ? ` · ${lang === 'am' ? 'እርስዎ' : 'You'}` : ''}
            </small>
            <span>
              {latest.content ||
                (latest.media?.kind === 'voice'
                  ? lang === 'am' ? 'የድምጽ መልእክት' : 'Voice note'
                  : lang === 'am' ? 'የተያያዘ ፎቶ' : 'Attached photo')}
            </span>
          </span>
          <IconChevron width={15} height={15} />
        </button>
      )}

      <div className="react-row" role="group" aria-label={lang === 'am' ? 'ምላሾች' : 'Reactions'}>
        {REACTIONS.map(({ kind, label, labelAm }) => {
          const active = mine === kind;
          return (
            <button
              type="button"
              key={kind}
              className="react"
              data-kind={kind}
              data-active={active}
              data-pop={popping === kind}
              data-zero={counts[kind] === 0}
              aria-pressed={active}
              aria-label={`${lang === 'am' ? labelAm : label}, ${counts[kind]}`}
              title={active ? (lang === 'am' ? 'ለመሻር ይንኩ' : 'Tap to undo') : lang === 'am' ? labelAm : label}
              onPointerDown={() => void loadAnimation(kind).catch(() => undefined)}
              onClick={(event) => void toggle(kind, event.currentTarget)}
            >
              <ReactionBadge key={popping === kind ? pops : 'rest'} kind={kind} />
              <span className="react-count">{counts[kind]}</span>
            </button>
          );
        })}
        {(confession.authorGender === 'male' || confession.authorGender === 'female') && (
          <span
            className="react-gender"
            data-gender={confession.authorGender}
            aria-label={
              confession.authorGender === 'male'
                ? lang === 'am' ? 'ወንድ' : 'Male'
                : lang === 'am' ? 'ሴት' : 'Female'
            }
          >
            {confession.authorGender === 'male' ? <IconMale width={13} height={13} /> : <IconFemale width={13} height={13} />}
            <span>
              {confession.authorGender === 'male'
                ? lang === 'am' ? 'ወንድ' : 'Male'
                : lang === 'am' ? 'ሴት' : 'Female'}
            </span>
          </span>
        )}
      </div>

      <div className="card-actions">
        <button
          type="button"
          className="act"
          onClick={() => {
            haptic('tap');
            setOpenComments(true);
          }}
          aria-label={lang === 'am' ? 'አስተያየቶች' : 'Comments'}
        >
          <IconComment width={17} height={17} />
          <span>
            {comments === 0
              ? lang === 'am' ? 'አስተያየት' : 'Comment'
              : `${comments} ${lang === 'am' ? 'አስተያየቶች' : comments === 1 ? 'comment' : 'comments'}`}
          </span>
        </button>
        <button
          type="button"
          className="act"
          data-saved={saved}
          aria-pressed={saved}
          onClick={toggleSave}
          aria-label={saved ? (lang === 'am' ? 'ከተቀመጡት አስወግድ' : 'Remove bookmark') : (lang === 'am' ? 'አስቀምጥ' : 'Save confession')}
        >
          {saved ? <IconBookmarkFilled width={16} height={16} /> : <IconBookmark width={16} height={16} />}
          <span>{saved ? (lang === 'am' ? 'ተቀምጧል' : 'Saved') : (lang === 'am' ? 'አስቀምጥ' : 'Save')}</span>
        </button>
        <button type="button" className="act act-share" onClick={share} aria-label={lang === 'am' ? 'አጋራ' : 'Share'}>
          <IconShare width={17} height={17} />
          <span>{lang === 'am' ? 'አጋራ' : 'Share'}</span>
        </button>
        <button
          type="button"
          className="act act-report"
          data-reported={reported}
          aria-pressed={reported}
          onClick={() => {
            haptic('tap');
            if (reported) {
              onToast(lang === 'am' ? 'ይህን ልጥፍ አስቀድመው አሳውቀዋል' : 'You already reported this confession');
              return;
            }
            setOpenReport(true);
          }}
          aria-label={reported ? (lang === 'am' ? 'ተሳውቋል' : 'Reported') : (lang === 'am' ? 'አሳውቅ' : 'Report confession')}
          title={reported ? (lang === 'am' ? 'ተሳውቋል' : 'Reported') : (lang === 'am' ? 'አሳውቅ' : 'Report')}
        >
          <IconFlag width={16} height={16} />
          <span>{reported ? (lang === 'am' ? 'ተሳውቋል' : 'Reported') : (lang === 'am' ? 'አሳውቅ' : 'Report')}</span>
        </button>
      </div>

      {openComments && (
        <CommentsSheet
          confession={confession}
          lang={lang}
          focusCommentId={sheetFocusId}
          onClose={() => {
            setCommentRev((r) => r + 1);
            setSheetFocusId(null);
            setOpenComments(false);
          }}
          onCount={(n) => {
            setComments(n);
            setCommentRev((r) => r + 1);
          }}
        />
      )}

      {openReport && (
        <ReportSheet
          confession={confession}
          lang={lang}
          onClose={() => setOpenReport(false)}
          onSubmitted={() => {
            setReported(true);
            setOpenReport(false);
            onToast(
              lang === 'am'
                ? 'ሪፖርትዎ ተልኳል — አስተዳዳሪዎች ይገመግሙታል'
                : 'Report submitted — moderators will review it',
            );
          }}
        />
      )}

      {openShare && (
        <ShareSheet
          confession={confession}
          authorName={postAuthor.name}
          lang={lang}
          onClose={() => setOpenShare(false)}
          onToast={onToast}
        />
      )}
    </article>
  );
});
