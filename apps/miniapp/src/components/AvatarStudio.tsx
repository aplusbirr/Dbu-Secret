import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  AVATAR_CHARACTERS,
  AVATAR_FRAMES,
  AVATAR_PATTERNS,
  AVATAR_THEMES,
  avatarHandle,
  characterByEmoji,
  frameById,
  lookForGender,
  patternById,
  randomizeLook,
  themeById,
  type AvatarCategory,
  type AvatarFrameId,
  type AvatarLook,
  type AvatarPatternId,
  type AvatarThemeId,
} from '../avatar';
import { ALIAS_MAX, validateAlias, type UserGender } from '../storage';
import { haptic, useTelegramBack } from '../telegram';
import { CharacterArt } from './AvatarCharacters';
import {
  IconCheck,
  IconClose,
  IconFemale,
  IconMale,
  IconPencil,
  IconSearch,
  IconShuffle,
  IconSparkle,
} from './Icons';
import { UserAvatar } from './UserAvatar';

type FilterCat = 'all' | AvatarCategory;
type StudioTab = 'character' | 'pattern' | 'frame' | 'theme';

const STUDIO_TABS: StudioTab[] = ['character', 'pattern', 'frame', 'theme'];

const copy = {
  en: {
    title: '3D Avatar Studio',
    sub: 'Design your 3D identity badge, gender icon & anonymous look.',
    tabs: {
      character: 'Character',
      pattern: 'Backdrop',
      frame: 'Frame',
      theme: 'Palette',
    } as Record<StudioTab, string>,
    frameDesc: {
      squircle: 'Sculpted 3D rounded tile',
      circle: 'Precision bevel medallion',
      ring: 'Dual-halo glowing crest',
      prism: 'Faceted 3D prism gem',
    } as Record<AvatarFrameId, string>,
    genderLabel: 'Profile icon',
    genderAll: 'Any',
    genderMale: 'Male',
    genderFemale: 'Female',
    searchPlaceholder: 'Search 58 characters…',
    noCharMatch: 'No characters match your search.',
    editName: 'Edit name',
    saveNameDone: 'Done',
    nameErrEmpty: 'Pick a name first',
    nameErrLong: `Max ${ALIAS_MAX} characters`,
    shuffle: 'Shuffle',
    reset: 'Reset',
    save: 'Save profile',
    cancel: 'Cancel',
    unsaved: 'Previewing 3D changes',
    hint: 'Your look & gender icon stay completely anonymous.',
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
    title: '3D የምስል ስቱዲዮ',
    sub: 'የ3D መገለጫ ምስልዎን፣ የጾታ ምልክትዎንና ስምዎን ያስተካክሉ።',
    tabs: {
      character: 'ምልክት',
      pattern: 'ጀርባ',
      frame: 'ቅርጽ',
      theme: 'ቀለም',
    } as Record<StudioTab, string>,
    frameDesc: {
      squircle: 'ለስላሳ 3D ማዕዘን',
      circle: 'ክብ 3D ባጅ',
      ring: 'ድርብ አንጸባራቂ ቀለበት',
      prism: 'ልዩ 3D ቅርጽ',
    } as Record<AvatarFrameId, string>,
    genderLabel: 'የመገለጫ ምልክት',
    genderAll: 'ሁሉም',
    genderMale: 'ወንድ',
    genderFemale: 'ሴት',
    searchPlaceholder: '58 ምስሎችን ፈልግ…',
    noCharMatch: 'ከፍለጋዎ ጋር የሚዛመድ ምስል የለም።',
    editName: 'ስም ቀይር',
    saveNameDone: 'እሺ',
    nameErrEmpty: 'መጀመሪያ ስም ይጻፉ',
    nameErrLong: `እስከ ${ALIAS_MAX} ፊደል`,
    shuffle: 'ቀላቅል',
    reset: 'መልስ',
    save: 'መገለጫ አስቀምጥ',
    cancel: 'ተወው',
    unsaved: 'አዲስ 3D ቅድመ-ዕይታ',
    hint: 'ምስልዎና የጾታ ምልክትዎ ስም-አልባ ሆነው ይቆያሉ።',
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
  gender?: UserGender | null;
  /** Set while the gender cannot change; says until when. */
  genderLockedNote?: string | null;
  canRename?: boolean;
  onClose: () => void;
  onSave: (look: AvatarLook, gender?: UserGender | null, nextName?: string) => void;
}

export function AvatarStudio({
  lang,
  look,
  name,
  gender = null,
  genderLockedNote = null,
  canRename = false,
  onClose,
  onSave,
}: Props) {
  const c = copy[lang];
  const [draft, setDraft] = useState<AvatarLook>(look);
  const [draftGender, setDraftGender] = useState<UserGender | null>(gender);
  const [draftName, setDraftName] = useState(name);
  const [editingName, setEditingName] = useState(false);
  const [nameErr, setNameErr] = useState<'empty' | 'long' | null>(null);
  const [studioTab, setStudioTab] = useState<StudioTab>('character');
  const [cat, setCat] = useState<FilterCat>('all');
  const [charQuery, setCharQuery] = useState('');

  const theme = themeById(draft.theme);
  const char = characterByEmoji(draft.emoji);
  const pattern = patternById(draft.pattern);
  const frame = frameById(draft.frame);

  const trimmedDraftName = draftName.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const nameChanged = canRename && trimmedDraftName.length > 0 && trimmedDraftName !== name;

  const dirty =
    draft.emoji !== look.emoji ||
    draft.theme !== look.theme ||
    draft.pattern !== look.pattern ||
    draft.frame !== look.frame ||
    draftGender !== gender ||
    nameChanged;

  const visibleCharacters = useMemo(() => {
    const q = charQuery.trim().toLowerCase();
    const list = AVATAR_CHARACTERS.filter((item) => {
      if (cat !== 'all' && item.category !== cat) return false;
      if (draftGender && item.gender && item.gender !== draftGender) return false;
      if (q && !`${item.label} ${item.am} ${item.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return list;
  }, [cat, draftGender, charQuery]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useTelegramBack(true, onClose);

  const pickGender = (next: UserGender | null) => {
    haptic('tap');
    setDraftGender(next);
    if (next) {
      setDraft((current) => lookForGender(current, next));
    }
  };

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
    setDraft((current) => randomizeLook(current, draftGender));
  };

  const reset = () => {
    haptic('tap');
    setDraft(look);
    setDraftGender(gender);
    setDraftName(name);
    setNameErr(null);
    setEditingName(false);
  };

  const finishNameEdit = () => {
    const res = validateAlias(draftName);
    if (res.error) {
      setNameErr(res.error);
      haptic('error');
      return;
    }
    if (res.value) setDraftName(res.value);
    setNameErr(null);
    setEditingName(false);
  };

  const save = () => {
    if (editingName) {
      const res = validateAlias(draftName);
      if (res.error) {
        setNameErr(res.error);
        haptic('error');
        return;
      }
      setDraftName(res.value ?? name);
    }
    haptic('success');
    const finalName = nameChanged ? trimmedDraftName : undefined;
    onSave(draft, draftGender, finalName);
  };

  const displayName = trimmedDraftName || name;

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
            className="studio-stage studio-stage-3d"
            data-avatar-theme={draft.theme}
            style={{ '--av-a': theme.a, '--av-b': theme.b, '--av-c': theme.c } as CSSProperties}
          >
            <div className="studio-stage-aura" aria-hidden="true" />
            <div className="studio-stage-pedestal">
              <span className="studio-stage-orbit" aria-hidden="true" />
              <UserAvatar
                look={draft}
                size="xl"
                gender={draftGender}
                animated
                label={c.emojiName(lang === 'am' ? char.am : char.label)}
              />
              <span className="studio-stage-floor" aria-hidden="true" />
            </div>

            <div className="studio-stage-info">
              <div className="studio-stage-title-row">
                <span className="studio-stage-char">{lang === 'am' ? char.am : char.label}</span>
                <span className="studio-stage-pill">{lang === 'am' ? theme.am : theme.en}</span>
                {draftGender && (
                  <span className="studio-stage-gender" data-gender={draftGender}>
                    {draftGender === 'male' ? <IconMale width={12} height={12} /> : <IconFemale width={12} height={12} />}
                    <span>{draftGender === 'male' ? c.genderMale : c.genderFemale}</span>
                  </span>
                )}
              </div>

              {editingName ? (
                <div className="studio-name-edit">
                  <input
                    className="name-input studio-name-input"
                    value={draftName}
                    maxLength={ALIAS_MAX}
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      if (nameErr) setNameErr(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        finishNameEdit();
                      }
                    }}
                    autoFocus
                  />
                  <button type="button" className="studio-tool-btn" onClick={finishNameEdit}>
                    <IconCheck width={12} height={12} />
                    <span>{c.saveNameDone}</span>
                  </button>
                  {nameErr && (
                    <small className="name-hint name-error">{nameErr === 'empty' ? c.nameErrEmpty : c.nameErrLong}</small>
                  )}
                </div>
              ) : (
                <div className="studio-name-row">
                  <span className="studio-stage-name">{displayName}</span>
                  {canRename && (
                    <button
                      type="button"
                      className="studio-rename-btn"
                      aria-label={c.editName}
                      title={c.editName}
                      onClick={() => setEditingName(true)}
                    >
                      <IconPencil width={12} height={12} />
                    </button>
                  )}
                </div>
              )}

              <span className="studio-stage-handle">{avatarHandle(displayName)}</span>
              <div className="studio-stage-specs" aria-hidden="true">
                <span>{lang === 'am' ? pattern.am : pattern.en}</span>
                <span>·</span>
                <span>{lang === 'am' ? frame.am : frame.en}</span>
              </div>
            </div>

            <div className="studio-stage-actions">
              <button type="button" className="studio-tool-btn" onClick={shuffle}>
                <IconShuffle width={14} height={14} />
                <span>{c.shuffle}</span>
              </button>
              {dirty && (
                <button type="button" className="studio-tool-btn studio-tool-ghost" onClick={reset}>
                  {c.reset}
                </button>
              )}
            </div>
          </div>

          <div className="studio-gender-bar" role="group" aria-label={c.genderLabel}>
            <span className="studio-gender-label">
              <IconSparkle width={13} height={13} />
              <span>{c.genderLabel}</span>
            </span>
            <div className="studio-gender-pills">
              <button
                type="button"
                className="studio-gender-btn"
                aria-pressed={draftGender === null}
                disabled={Boolean(genderLockedNote) && gender !== null}
                onClick={() => pickGender(null)}
              >
                <span>{c.genderAll}</span>
              </button>
              <button
                type="button"
                className="studio-gender-btn"
                data-gender="male"
                aria-pressed={draftGender === 'male'}
                disabled={Boolean(genderLockedNote) && gender !== 'male'}
                onClick={() => pickGender('male')}
              >
                <IconMale width={14} height={14} />
                <span>{c.genderMale}</span>
              </button>
              <button
                type="button"
                className="studio-gender-btn"
                data-gender="female"
                aria-pressed={draftGender === 'female'}
                disabled={Boolean(genderLockedNote) && gender !== 'female'}
                onClick={() => pickGender('female')}
              >
                <IconFemale width={14} height={14} />
                <span>{c.genderFemale}</span>
              </button>
            </div>
          </div>

          {genderLockedNote && <p className="studio-gender-note">{genderLockedNote}</p>}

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
              <div className="studio-char-search">
                <IconSearch width={15} height={15} />
                <input
                  type="search"
                  value={charQuery}
                  onChange={(e) => setCharQuery(e.target.value)}
                  placeholder={c.searchPlaceholder}
                  aria-label={c.searchPlaceholder}
                />
                {charQuery && (
                  <button type="button" className="studio-char-clear" onClick={() => setCharQuery('')} aria-label="Clear">
                    ✕
                  </button>
                )}
              </div>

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

              {visibleCharacters.length === 0 ? (
                <p className="studio-empty">{c.noCharMatch}</p>
              ) : (
                <div className="studio-char-grid studio-char-grid-3d" role="group" aria-label={c.tabs.character}>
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
              )}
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
