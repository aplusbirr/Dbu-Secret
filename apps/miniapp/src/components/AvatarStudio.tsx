import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  AVATAR_CHARACTERS,
  AVATAR_FRAMES,
  AVATAR_PATTERNS,
  AVATAR_THEMES,
  avatarHandle,
  characterByEmoji,
  frameById,
  patternById,
  randomizeLook,
  themeById,
  type AvatarCategory,
  type AvatarFrameId,
  type AvatarLook,
  type AvatarPatternId,
  type AvatarThemeId,
} from '../avatar';
import { haptic, useTelegramBack } from '../telegram';
import { CharacterArt } from './AvatarCharacters';
import { IconCheck, IconClose } from './Icons';
import { UserAvatar } from './UserAvatar';

type FilterCat = 'all' | AvatarCategory;
type StudioTab = 'character' | 'pattern' | 'frame' | 'theme';

const STUDIO_TABS: StudioTab[] = ['character', 'pattern', 'frame', 'theme'];

const copy = {
  en: {
    title: 'Avatar Studio',
    sub: 'Craft a signature anonymous persona for your posts and replies.',
    tabs: {
      character: 'Character',
      pattern: 'Backdrop',
      frame: 'Frame',
      theme: 'Palette',
    } as Record<StudioTab, string>,
    frameDesc: {
      squircle: 'Rounded editorial badge',
      circle: 'Classic clean medallion',
      ring: 'Double-halo profile ring',
      prism: 'Organic sculpted gem',
    } as Record<AvatarFrameId, string>,
    shuffle: 'Shuffle',
    reset: 'Reset',
    save: 'Save avatar',
    cancel: 'Cancel',
    unsaved: 'Previewing new look',
    savedState: 'Matches current avatar',
    hint: 'Your avatar look stays private on this device.',
    cats: {
      all: 'All',
      people: 'Students',
      heritage: 'Heritage',
      campus: 'Campus',
      wild: 'Wild',
      celestial: 'Sky',
      nature: 'Nature',
    } as Record<FilterCat, string>,
    emojiName: (label: string) => `${label} avatar`,
    pick: (name: string) => `${name} palette`,
  },
  am: {
    title: 'የምስል ስቱዲዮ',
    sub: 'ለልጥፎችዎና ምላሾችዎ ልዩ ስም-አልባ መገለጫ ይፍጠሩ።',
    tabs: {
      character: 'ምልክት',
      pattern: 'ጀርባ',
      frame: 'ቅርጽ',
      theme: 'ቀለም',
    } as Record<StudioTab, string>,
    frameDesc: {
      squircle: 'ለስላሳ ማዕዘን',
      circle: 'ክብ ባጅ',
      ring: 'ድርብ ቀለበት',
      prism: 'ልዩ ቅርጽ',
    } as Record<AvatarFrameId, string>,
    shuffle: 'ቀላቅል',
    reset: 'መልስ',
    save: 'ምስል አስቀምጥ',
    cancel: 'ተወው',
    unsaved: 'አዲስ ቅድመ-ዕይታ',
    savedState: 'የአሁኑ ምስል',
    hint: 'ምስልዎ በዚህ መሣሪያ ላይ ብቻ ይቆያል።',
    cats: {
      all: 'ሁሉም',
      people: 'ተማሪዎች',
      heritage: 'ባህል',
      campus: 'ግቢ',
      wild: 'እንስሳት',
      celestial: 'ሰማይ',
      nature: 'ተፈጥሮ',
    } as Record<FilterCat, string>,
    emojiName: (label: string) => `ምስል ${label}`,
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
  const [studioTab, setStudioTab] = useState<StudioTab>('character');
  const [cat, setCat] = useState<FilterCat>('all');

  const theme = themeById(draft.theme);
  const char = characterByEmoji(draft.emoji);
  const pattern = patternById(draft.pattern);
  const frame = frameById(draft.frame);

  const dirty =
    draft.emoji !== look.emoji ||
    draft.theme !== look.theme ||
    draft.pattern !== look.pattern ||
    draft.frame !== look.frame;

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

  const pickPattern = (nextPattern: AvatarPatternId) => {
    haptic('tap');
    setDraft((current) => ({ ...current, pattern: nextPattern }));
  };

  const pickFrame = (nextFrame: AvatarFrameId) => {
    haptic('tap');
    setDraft((current) => ({ ...current, frame: nextFrame }));
  };

  const shuffle = () => {
    haptic('tap');
    setDraft((current) => randomizeLook(current));
  };

  const reset = () => {
    haptic('tap');
    setDraft(look);
  };

  const save = () => {
    haptic('success');
    onSave(draft);
  };

  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label={c.title}>
      <div
        className="sheet avatar-sheet studio-sheet"
        data-avatar-theme={draft.theme}
        style={{ '--av-a': theme.a, '--av-b': theme.b, '--av-c': theme.c } as CSSProperties}
      >
        <header className="studio-head">
          <div>
            <h2>{c.title}</h2>
            <p>{c.sub}</p>
          </div>
          <button type="button" className="icon-btn icon-btn-tap" onClick={onClose} aria-label={lang === 'am' ? 'ዝጋ' : 'Close'}>
            <IconClose width={18} height={18} />
          </button>
        </header>

        <div className="studio-stage-wrap">
          <div
            className="studio-stage"
            data-avatar-theme={draft.theme}
            style={{ '--av-a': theme.a, '--av-b': theme.b, '--av-c': theme.c } as CSSProperties}
          >
            <div className="studio-stage-aura" aria-hidden="true" />
            <div className="studio-stage-pedestal">
              <span className="studio-stage-orbit" aria-hidden="true" />
              <UserAvatar look={draft} size="xl" animated label={c.emojiName(lang === 'am' ? char.am : char.label)} />
            </div>

            <div className="studio-stage-info">
              <div className="studio-stage-title-row">
                <span className="studio-stage-char">{lang === 'am' ? char.am : char.label}</span>
                <span className="studio-stage-pill">{lang === 'am' ? theme.am : theme.en}</span>
              </div>
              <span className="studio-stage-name">{name}</span>
              <span className="studio-stage-handle">{avatarHandle(name)}</span>
              <div className="studio-stage-specs" aria-hidden="true">
                <span>{lang === 'am' ? pattern.am : pattern.en}</span>
                <span>·</span>
                <span>{lang === 'am' ? frame.am : frame.en}</span>
              </div>
            </div>

            <div className="studio-stage-actions">
              <button type="button" className="studio-tool-btn" onClick={shuffle}>
                <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="16 3 21 3 21 8" />
                  <line x1="4" y1="20" x2="21" y2="3" />
                  <polyline points="21 16 21 21 16 21" />
                  <line x1="15" y1="15" x2="21" y2="21" />
                  <line x1="4" y1="4" x2="9" y2="9" />
                </svg>
                <span>{c.shuffle}</span>
              </button>
              {dirty && (
                <button type="button" className="studio-tool-btn studio-tool-ghost" onClick={reset}>
                  {c.reset}
                </button>
              )}
            </div>
          </div>

          <div className="studio-tabs" data-tab={studioTab} role="tablist" aria-label={c.title}>
            <span className="studio-tab-indicator" aria-hidden="true" />
            {STUDIO_TABS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                className="studio-tab"
                aria-selected={studioTab === key}
                onClick={() => {
                  haptic('tap');
                  setStudioTab(key);
                }}
              >
                {c.tabs[key]}
              </button>
            ))}
          </div>
        </div>

        <div className="sheet-body studio-body">
          {studioTab === 'character' && (
            <section className="studio-panel" role="tabpanel" aria-label={c.tabs.character}>
              <div className="avatar-cat-tabs" role="tablist" aria-label={c.tabs.character}>
                {(['all', 'people', 'heritage', 'campus', 'wild', 'celestial', 'nature'] as FilterCat[]).map((key) => (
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

              <div className="studio-char-grid" role="group" aria-label={c.tabs.character}>
                {visibleCharacters.map((item) => {
                  const active = item.emoji === draft.emoji;
                  const title = lang === 'am' ? item.am : item.label;
                  return (
                    <button
                      key={item.emoji}
                      type="button"
                      className="studio-char-card"
                      aria-pressed={active}
                      aria-label={title}
                      onClick={() => pickEmoji(item.emoji)}
                    >
                      <span className="studio-char-medallion" aria-hidden="true">
                        <CharacterArt emoji={item.emoji} className="studio-char-svg" />
                      </span>
                      <span className="studio-char-label">{title}</span>
                      {active && (
                        <span className="studio-card-check" aria-hidden="true">
                          <IconCheck width={10} height={10} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {studioTab === 'pattern' && (
            <section className="studio-panel" role="tabpanel" aria-label={c.tabs.pattern}>
              <div className="studio-preview-grid" role="group" aria-label={c.tabs.pattern}>
                {AVATAR_PATTERNS.map((item) => {
                  const active = item.id === draft.pattern;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="studio-preview-card"
                      aria-pressed={active}
                      onClick={() => pickPattern(item.id)}
                    >
                      <UserAvatar look={{ ...draft, pattern: item.id }} size="md" />
                      <span className="studio-preview-title">{lang === 'am' ? item.am : item.en}</span>
                      {active && (
                        <span className="studio-card-check" aria-hidden="true">
                          <IconCheck width={10} height={10} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {studioTab === 'frame' && (
            <section className="studio-panel" role="tabpanel" aria-label={c.tabs.frame}>
              <div className="studio-frame-grid" role="group" aria-label={c.tabs.frame}>
                {AVATAR_FRAMES.map((item) => {
                  const active = item.id === draft.frame;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="studio-frame-card"
                      aria-pressed={active}
                      onClick={() => pickFrame(item.id)}
                    >
                      <UserAvatar look={{ ...draft, frame: item.id }} size="lg" />
                      <div className="studio-frame-text">
                        <strong>{lang === 'am' ? item.am : item.en}</strong>
                        <span>{c.frameDesc[item.id]}</span>
                      </div>
                      {active && (
                        <span className="studio-card-check" aria-hidden="true">
                          <IconCheck width={10} height={10} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {studioTab === 'theme' && (
            <section className="studio-panel" role="tabpanel" aria-label={c.tabs.theme}>
              <div className="studio-theme-grid" role="group" aria-label={c.tabs.theme}>
                {AVATAR_THEMES.map((item) => {
                  const active = item.id === draft.theme;
                  const label = lang === 'am' ? item.am : item.en;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="studio-theme-card"
                      aria-pressed={active}
                      aria-label={c.pick(item.en)}
                      onClick={() => pickTheme(item.id)}
                    >
                      <span
                        className="studio-theme-orb"
                        aria-hidden="true"
                        style={{ background: `linear-gradient(145deg, ${item.a}, ${item.b} 62%, ${item.c})` }}
                      >
                        {active && <IconCheck width={14} height={14} />}
                      </span>
                      <span className="studio-theme-name">{label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <footer className="studio-foot">
          <span className="studio-foot-status" data-dirty={dirty || undefined}>
            {dirty ? c.unsaved : c.hint}
          </span>
          <div className="studio-foot-actions">
            <button type="button" className="avatar-cancel" onClick={onClose}>
              {c.cancel}
            </button>
            <button type="button" className="avatar-save" onClick={save}>
              <IconCheck width={16} height={16} /> {c.save}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
