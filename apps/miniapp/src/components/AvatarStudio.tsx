import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  AVATAR_CHARACTERS,
  AVATAR_FRAMES,
  AVATAR_PATTERNS,
  AVATAR_THEMES,
  avatarHandle,
  randomizeLook,
  themeById,
  type AvatarCategory,
  type AvatarFrameId,
  type AvatarLook,
  type AvatarPatternId,
  type AvatarThemeId,
} from '../avatar';
import { haptic, useTelegramBack } from '../telegram';
import { IconCheck, IconClose, IconSparkle } from './Icons';
import { UserAvatar } from './UserAvatar';

type FilterCat = 'all' | AvatarCategory;

const copy = {
  en: {
    title: 'Avatar Studio',
    sub: 'Pick a character, pattern, frame and colour for your anonymous profile.',
    look: 'Character',
    pattern: 'Backdrop pattern',
    frame: 'Frame shape',
    theme: 'Colour palette',
    shuffle: 'Shuffle',
    save: 'Save avatar',
    cancel: 'Cancel',
    hint: 'Your avatar, pattern and anonymous handle stay on this device only.',
    cats: {
      all: 'All',
      wild: 'Wild',
      celestial: 'Sky',
      campus: 'Campus',
      nature: 'Nature',
    } as Record<FilterCat, string>,
    emojiName: (emoji: string) => `Avatar ${emoji}`,
    pick: (name: string) => `${name} palette`,
  },
  am: {
    title: 'የምስል ስቱዲዮ',
    sub: 'ለስም-አልባ መገለጫዎ ምልክት፣ ንድፍ፣ ቅርጽና ቀለም ይምረጡ።',
    look: 'ምልክት',
    pattern: 'የጀርባ ንድፍ',
    frame: 'የክፈፍ ቅርጽ',
    theme: 'ቀለም',
    shuffle: 'ቀላቅል',
    save: 'ምስል አስቀምጥ',
    cancel: 'ተወው',
    hint: 'ምስልዎ፣ ንድፍዎ እና ስም-አልባ ስምዎ በዚህ መሣሪያ ላይ ብቻ ይቆያሉ።',
    cats: {
      all: 'ሁሉም',
      wild: 'እንስሳት',
      celestial: 'ሰማይ',
      campus: 'ግቢ',
      nature: 'ተፈጥሮ',
    } as Record<FilterCat, string>,
    emojiName: (emoji: string) => `ምስል ${emoji}`,
    pick: (name: string) => `የ${name} ቀለም`,
  },
};

interface Props {
  lang: 'en' | 'am';
  look: AvatarLook;
  name: string;
  onClose: () => void;
  onSave: (look: AvatarLook) => void;
}

export function AvatarStudio({ lang, look, name, onClose, onSave }: Props) {
  const c = copy[lang];
  const [draft, setDraft] = useState<AvatarLook>(look);
  const [cat, setCat] = useState<FilterCat>('all');
  const theme = themeById(draft.theme);

  const visibleCharacters = useMemo(
    () => (cat === 'all' ? AVATAR_CHARACTERS : AVATAR_CHARACTERS.filter((item) => item.category === cat)),
    [cat],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useTelegramBack(true, onClose);

  const pickEmoji = (emoji: string) => {
    haptic('tap');
    setDraft((current) => ({ ...current, emoji }));
  };

  const pickTheme = (id: AvatarThemeId) => {
    haptic('tap');
    setDraft((current) => ({ ...current, theme: id }));
  };

  const pickPattern = (pattern: AvatarPatternId) => {
    haptic('tap');
    setDraft((current) => ({ ...current, pattern }));
  };

  const pickFrame = (frame: AvatarFrameId) => {
    haptic('tap');
    setDraft((current) => ({ ...current, frame }));
  };

  const shuffle = () => {
    haptic('tap');
    setDraft((current) => randomizeLook(current));
  };

  const save = () => {
    haptic('success');
    onSave(draft);
  };

  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label={c.title}>
      <div
        className="sheet avatar-sheet"
        data-avatar-theme={draft.theme}
        style={{ '--av-a': theme.a, '--av-b': theme.b, '--av-c': theme.c } as CSSProperties}
      >
        <header className="privacy-head">
          <div>
            <h2>{c.title}</h2>
            <p>{c.sub}</p>
          </div>
          <button type="button" className="icon-btn icon-btn-tap" onClick={onClose} aria-label={lang === 'am' ? 'ዝጋ' : 'Close'}>
            <IconClose width={18} height={18} />
          </button>
        </header>

        <div className="sheet-body avatar-body">
          <div
            className="avatar-stage"
            data-avatar-theme={draft.theme}
            style={{ '--av-a': theme.a, '--av-b': theme.b, '--av-c': theme.c } as CSSProperties}
          >
            <div className="avatar-stage-glow" aria-hidden="true" />
            <UserAvatar look={draft} size="xl" animated label={c.emojiName(draft.emoji)} />
            <div className="avatar-stage-meta">
              <span className="avatar-stage-name">{name}</span>
              <span className="avatar-stage-handle">{avatarHandle(name)}</span>
              <span className="avatar-stage-theme">
                <IconSparkle width={12} height={12} /> {lang === 'am' ? theme.am : theme.en}
              </span>
            </div>
            <button type="button" className="avatar-shuffle-btn" onClick={shuffle}>
              <svg viewBox="0 0 24 24" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="16 3 21 3 21 8" />
                <line x1="4" y1="20" x2="21" y2="3" />
                <polyline points="21 16 21 21 16 21" />
                <line x1="15" y1="15" x2="21" y2="21" />
                <line x1="4" y1="4" x2="9" y2="9" />
              </svg>
              <span>{c.shuffle}</span>
            </button>
          </div>

          <section className="avatar-section">
            <div className="avatar-section-head">
              <h3>{c.look}</h3>
              <span>{visibleCharacters.length} / {AVATAR_CHARACTERS.length}</span>
            </div>
            <div className="avatar-cat-tabs" role="tablist" aria-label={c.look}>
              {(['all', 'wild', 'celestial', 'campus', 'nature'] as FilterCat[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  className="avatar-cat-tab"
                  aria-selected={cat === key}
                  onClick={() => {
                    haptic('tap');
                    setCat(key);
                  }}
                >
                  {c.cats[key]}
                </button>
              ))}
            </div>
            <div className="emoji-grid" role="group" aria-label={c.look}>
              {visibleCharacters.map((item) => {
                const active = item.emoji === draft.emoji;
                return (
                  <button
                    key={item.emoji}
                    type="button"
                    className="emoji-choice"
                    aria-pressed={active}
                    aria-label={lang === 'am' ? item.am : item.label}
                    title={lang === 'am' ? item.am : item.label}
                    onClick={() => pickEmoji(item.emoji)}
                  >
                    <span aria-hidden="true">{item.emoji}</span>
                    {active && (
                      <span className="emoji-check" aria-hidden="true">
                        <IconCheck width={10} height={10} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="avatar-section">
            <div className="avatar-section-head">
              <h3>{c.pattern}</h3>
              <span>{AVATAR_PATTERNS.find((p) => p.id === draft.pattern)?.[lang] ?? draft.pattern}</span>
            </div>
            <div className="pattern-grid" role="group" aria-label={c.pattern}>
              {AVATAR_PATTERNS.map((item) => {
                const active = item.id === draft.pattern;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="pattern-choice"
                    aria-pressed={active}
                    onClick={() => pickPattern(item.id)}
                  >
                    <UserAvatar look={{ ...draft, pattern: item.id }} size="sm" />
                    <span>{lang === 'am' ? item.am : item.en}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="avatar-section">
            <div className="avatar-section-head">
              <h3>{c.frame}</h3>
              <span>{AVATAR_FRAMES.find((f) => f.id === draft.frame)?.[lang] ?? draft.frame}</span>
            </div>
            <div className="frame-grid" role="group" aria-label={c.frame}>
              {AVATAR_FRAMES.map((item) => {
                const active = item.id === draft.frame;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="frame-choice"
                    aria-pressed={active}
                    onClick={() => pickFrame(item.id)}
                  >
                    <UserAvatar look={{ ...draft, frame: item.id }} size="sm" />
                    <span>{lang === 'am' ? item.am : item.en}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="avatar-section">
            <div className="avatar-section-head">
              <h3>{c.theme}</h3>
              <span>{lang === 'am' ? theme.am : theme.en}</span>
            </div>
            <div className="theme-grid" role="group" aria-label={c.theme}>
              {AVATAR_THEMES.map((item) => {
                const active = item.id === draft.theme;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="theme-choice"
                    aria-pressed={active}
                    aria-label={c.pick(item.en)}
                    onClick={() => pickTheme(item.id)}
                  >
                    <span
                      className="theme-swatch"
                      aria-hidden="true"
                      style={{ background: `linear-gradient(145deg, ${item.a}, ${item.b} 65%, ${item.c})` }}
                    >
                      {active && <IconCheck width={13} height={13} />}
                    </span>
                    <span className="theme-name">{lang === 'am' ? item.am : item.en}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <p className="avatar-hint">{c.hint}</p>
        </div>

        <footer className="avatar-foot">
          <button type="button" className="avatar-cancel" onClick={onClose}>
            {c.cancel}
          </button>
          <button type="button" className="avatar-save" onClick={save}>
            <IconCheck width={16} height={16} /> {c.save}
          </button>
        </footer>
      </div>
    </div>
  );
}
