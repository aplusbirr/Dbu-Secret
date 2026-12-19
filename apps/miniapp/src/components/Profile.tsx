import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { tgUser, haptic } from '../telegram';
import {
  ALIAS_MAX,
  ensureAlias,
  generateAnonName,
  readGender,
  readOwnConfessions,
  readSavedIds,
  validateAlias,
  writeAlias,
  writeGender,
  type UserGender,
} from '../storage';
import { failureNote, loadMyGender, loadMyUsernameStatus, saveMyGender, saveMyUsername } from '../api';
import { loadReactionsReceived, type ReactionsReceived } from '../stats';
import { reactionMeta } from '../data';
import { ReactionBadge } from './Reactions';
import {
  avatarHandle,
  ensureAvatarLook,
  lookForGender,
  randomizeLook,
  themeById,
  writeAvatarLook,
  type AvatarLook,
} from '../avatar';
import { readReferral, readProgram, subscribeToProgram } from '../referral';
import { PrivacySheet } from './PrivacySheet';
import { AvatarStudio } from './AvatarStudio';
import { MyConfessions } from './MyConfessions';
import { ReferralSheet } from './Referral';
import { UserAvatar } from './UserAvatar';
import {
  IconCheck,
  IconChevron,
  IconComment,
  IconCopy,
  IconFemale,
  IconGlobe,
  IconLock,
  IconMale,
  IconPencil,
  IconShare,
  IconShield,
  IconShuffle,
  IconSparkle,
  IconUser,
} from './Icons';

interface Props {
  lang: 'en' | 'am';
  refreshKey?: number;
  onLang: (lang: 'en' | 'am') => void;
  onToast: (message: string) => void;
  onCompose: () => void;
  isAdmin: boolean;
  onOpenAdmin: () => void;
  initialPrivacyTab?: 'identity' | 'rules' | null;
}

export function Profile({ lang, refreshKey = 0, onLang, onToast, onCompose, isAdmin, onOpenAdmin, initialPrivacyTab = null }: Props) {
  const fallbackName = lang === 'am' ? 'አስተዋጽኦ አድራጊ' : 'Anonymous student';
  const [alias, setAlias] = useState<string | null>(() => ensureAlias());
  const [gender, setGender] = useState<UserGender | null>(() => readGender());
  const [savingGender, setSavingGender] = useState(false);
  const [genderNextChange, setGenderNextChange] = useState<string | null>(null);
  const [look, setLook] = useState<AvatarLook>(() =>
    ensureAvatarLook(tgUser?.id ? String(tgUser.id) : alias ?? ensureAlias()),
  );
  const [studioOpen, setStudioOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draft, setDraft] = useState('');
  const [nameError, setNameError] = useState<'empty' | 'long' | 'taken' | 'unavailable' | null>(null);
  const [aliasReady, setAliasReady] = useState(false);
  const [aliasNextChangeAt, setAliasNextChangeAt] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [copied, setCopied] = useState(false);

  const [privacyTab, setPrivacyTab] = useState<'identity' | 'rules' | null>(initialPrivacyTab);
  const [referralOpen, setReferralOpen] = useState(false);
  const [mineOpen, setMineOpen] = useState(false);

  const [referral, setReferral] = useState(() => readReferral());
  const [program, setProgram] = useState(() => readProgram());
  const [myPosts, setMyPosts] = useState(() => readOwnConfessions());
  const [savedCount, setSavedCount] = useState(() => readSavedIds().length);
  const nameRef = useRef<HTMLInputElement>(null);
  const [received, setReceived] = useState<ReactionsReceived | null>(null);

  useEffect(() => {
    let active = true;
    loadReactionsReceived()
      .then((stats) => {
        if (active) setReceived(stats);
      })
      .catch(() => {
        /* the count just stays hidden if it cannot be loaded */
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () =>
      subscribeToProgram(() => {
        setProgram(readProgram());
        setReferral(readReferral());
      }),
    [],
  );

  useEffect(() => {
    if (referralOpen) {
      setReferral(readReferral());
      setProgram(readProgram());
    }
  }, [referralOpen]);

  useEffect(() => {
    writeAvatarLook(look);
  }, [look]);

  useEffect(() => {
    let active = true;
    loadMyUsernameStatus()
      .then((status) => {
        if (!active) return;
        writeAlias(status.alias);
        setAlias(status.alias);
        setAliasNextChangeAt(status.nextChangeAt);
        setAliasReady(true);
      })
      .catch(() => {
        if (active) setAliasReady(false);
      });
    loadMyGender()
      .then((server) => {
        if (!active) return;
        setGenderNextChange(server.nextChangeAt);
        // An account that never chose keeps what this device has; a removed choice stays removed.
        if (server.gender === null && !server.nextChangeAt) return;
        writeGender(server.gender);
        setGender(server.gender);
      })
      .catch(() => {
        /* keep local gender setting if server is offline */
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (aliasReady) writeAlias(alias);
  }, [alias, aliasReady]);

  useEffect(() => {
    if (editingName) nameRef.current?.focus();
  }, [editingName]);

  useEffect(() => {
    setMyPosts(readOwnConfessions());
    setSavedCount(readSavedIds().length);
  }, [mineOpen, refreshKey]);

  const name = alias ?? fallbackName;
  const handle = avatarHandle(name);
  const theme = themeById(look.theme);
  const lookVars = { '--av-a': theme.a, '--av-b': theme.b, '--av-c': theme.c } as CSSProperties;
  const pendingCount = myPosts.filter((post) => post.status === 'pending').length;

  const t = lang === 'am'
    ? {
        protected: 'ማንነትዎ ተጠብቋል',
        joined: 'ከ Dec 2026',
        editName: 'ስም ቀይር',
        shuffle: 'ቀላቅል',
        studio: 'ምስል ስቱዲዮ',
        save: 'አስቀምጥ',
        cancel: 'ተው',
        randomName: 'አዲስ ስም',
        nameLabel: 'ስም-አልባ ስም',
        namePlaceholder: 'ለምሳሌ፡ ጸጥተኛ ንስር',
        nameHint: `ሌሎች ከዚህ ስም የተሰራ ቅጽል ስም ያያሉ · እስከ ${ALIAS_MAX} ፊደል`,
        nameSyncing: 'ልዩ ስምዎ ከመለያዎ ጋር እየተመሳሰለ ነው…',
        errEmpty: 'መጀመሪያ ስም ይጻፉ',
        errTaken: 'ይህ ስም ተይዟል። ሌላ ይሞክሩ።',
        errUnavailable: 'ልዩነቱን ማረጋገጥ አልተቻለም። ግንኙነትዎን አረጋግጠው እንደገና ይሞክሩ።',
        errLong: `${ALIAS_MAX} ፊደል ብቻ`,
        sent: 'የተላኩ',
        reactionsMetric: 'ግብረ መልስ',
        reactionsCaption: 'ልጥፎችዎ ያገኙት ግብረ መልስ',
        inReview: 'በግምገማ',
        saved: 'የተቀመጡ',
        activityGroup: 'እንቅስቃሴና ግብዣ',
        prefsGroup: 'ምርጫዎች',
        safetyGroup: 'ግላዊነትና ደህንነት',
        myConfessions: 'የእኔ ምስጢሮች',
        myConfessionsSub: 'ሁኔታና የአስተያየት ክሮች',
        invite: 'ጓደኞችን ጋብዝ',
        invitePaused: 'በአስተዳዳሪ ተቆሟል',
        inviteMeta: `${referral.points} ነጥብ · ${referral.confirmed.length} ተቀላቅለዋል`,
        genderLabel: 'ጾታ',
        genderSub: 'ሚስጥራዊ · በ30 ቀን አንድ ጊዜ መቀየር ይቻላል',
        male: 'ወንድ',
        female: 'ሴት',
        language: 'ቋንቋ',
        languageSub: 'የመተግበሪያው ቋንቋ',
        languageVal: 'አማርኛ',
        privacy: 'ማንነትና ግላዊነት',
        privacySub: 'የቴሌግራም ማንነትዎ በፍጹም አይታተምም፤ ሌሎች ከተጠቃሚ ስምዎ የተሰራ ቅጽል ስም ያያሉ',
        privacyVal: 'ተጠብቋል',
        rules: 'የማህበረሰብ ደንቦች',
        rulesSub: 'ምን ይታተማል፣ ምን አይታተምም',
        admin: 'የግምገማ ወረፋ',
        adminSub: 'የተላኩ ምስጢሮችን ገምግም',
        footer: 'DBU Secret · @dbusecretbot · ደብረ ብርሃን ዩኒቨርሲቲ',
      }
    : {
        protected: 'Identity protected',
        joined: 'Joined Dec 2026',
        editName: 'Rename',
        shuffle: 'Shuffle',
        studio: 'Avatar Studio',
        save: 'Save',
        cancel: 'Cancel',
        randomName: 'Random name',
        nameLabel: 'Anonymous name',
        namePlaceholder: 'e.g. Amber Falcon',
        nameHint: `Others see a nickname made from this username · max ${ALIAS_MAX} chars`,
        nameSyncing: 'Syncing your unique username with your account…',
        errEmpty: 'Pick a name first',
        errTaken: 'That name is already taken. Try another.',
        errUnavailable: 'Could not verify uniqueness. Check your connection and try again.',
        errLong: `Keep it under ${ALIAS_MAX} characters`,
        sent: 'Sent',
        reactionsMetric: 'Reactions',
        reactionsCaption: 'What your confessions have received',
        inReview: 'In review',
        saved: 'Saved',
        activityGroup: 'Activity & invites',
        prefsGroup: 'Preferences',
        safetyGroup: 'Privacy & safety',
        myConfessions: 'My confessions',
        myConfessionsSub: 'Review status and comment threads',
        invite: 'Invite friends',
        invitePaused: 'Paused by moderators',
        inviteMeta: `${referral.points} points · ${referral.confirmed.length} joined`,
        genderLabel: 'Gender',
        genderSub: 'Private · can change once every 30 days',
        male: 'Male',
        female: 'Female',
        language: 'Language',
        languageSub: 'App reading language',
        languageVal: 'English',
        privacy: 'Anonymity & privacy',
        privacySub: 'Your Telegram identity is never published; others see a nickname made from your username',
        privacyVal: 'Protected',
        rules: 'Community rules',
        rulesSub: 'What gets published and what does not',
        admin: 'Moderation queue',
        adminSub: 'Review incoming confessions',
        footer: 'DBU Secret · @dbusecretbot · Debre Birhan University',
      };

  function startNameEdit() {
    if (aliasNextChangeAt && Date.parse(aliasNextChangeAt) > Date.now()) {
      const date = new Date(aliasNextChangeAt).toLocaleDateString(lang === 'am' ? 'am-ET' : 'en-GB', { day: 'numeric', month: 'long' });
      haptic('error');
      onToast(lang === 'am' ? `ስም እንደገና መቀየር የሚችሉት ${date} ነው` : `You can change your username again on ${date}`);
      return;
    }
    haptic('tap');
    setDraft(alias ?? '');
    setNameError(null);
    setEditingName(true);
  }

  async function saveName() {
    const result = validateAlias(draft);
    if (result.error) {
      setNameError(result.error);
      haptic('error');
      return;
    }
    if (!result.value) {
      setNameError('empty');
      haptic('error');
      return;
    }
    if (!aliasReady) {
      setNameError('unavailable');
      haptic('error');
      return;
    }
    setSavingName(true);
    try {
      const saved = await saveMyUsername(result.value);
      setAlias(saved);
      writeAlias(saved);
      setEditingName(false);
      onToast(lang === 'am' ? 'ልዩ ስምዎ ተቀይሯል' : 'Unique username updated');
      haptic('success');
    } catch (error) {
      const failure = error as Error & { status?: number; code?: string };
      setNameError(failure.code === 'username_taken' || failure.status === 409 ? 'taken' : 'unavailable');
      haptic('error');
    } finally {
      setSavingName(false);
    }
  }

  function rollNewName() {
    const fresh = generateAnonName();
    setDraft(fresh);
    setNameError(null);
    haptic('tap');
  }

  function shuffleIdentity() {
    haptic('success');
    const next = randomizeLook(look, gender);
    setLook(next);
    onToast(lang === 'am' ? 'አዲስ ምስል ተመርጧል' : 'New avatar look applied');
  }

  const genderLockedUntil = genderNextChange && Date.parse(genderNextChange) > Date.now()
    ? new Date(genderNextChange).toLocaleDateString(lang === 'am' ? 'am-ET' : 'en-GB', { day: 'numeric', month: 'long' })
    : null;
  const genderLockedNote = genderLockedUntil
    ? (lang === 'am' ? `ጾታን እንደገና መቀየር የሚችሉት ${genderLockedUntil} ነው` : `You can change gender again on ${genderLockedUntil}`)
    : null;

  /* Saves a new gender, asking first when it would use up the month's change. False when nothing was saved. */
  async function changeGender(next: UserGender | null): Promise<boolean> {
    if (savingGender || next === gender) return false;
    if (genderLockedNote) {
      haptic('error');
      onToast(genderLockedNote);
      return false;
    }
    const question = lang === 'am'
      ? 'ጾታ መቀየር የሚቻለው በ30 ቀን አንድ ጊዜ ብቻ ነው። ይቀየር?'
      : 'You can change your gender only once every 30 days. Change it now?';
    if (gender && !window.confirm(question)) return false;
    setSavingGender(true);
    try {
      const saved = await saveMyGender(next);
      writeGender(saved.gender);
      setGender(saved.gender);
      setGenderNextChange(saved.nextChangeAt);
      return true;
    } catch (cause) {
      haptic('error');
      onToast(failureNote(cause, lang === 'am' ? 'ጾታ አልተቀመጠም፤ እንደገና ይሞክሩ' : 'Gender was not saved. Try again.', {
        gender_locked: lang === 'am' ? 'ጾታ መቀየር የሚቻለው በ30 ቀን አንድ ጊዜ ነው' : 'You can change your gender once every 30 days.',
      }));
      return false;
    } finally {
      setSavingGender(false);
    }
  }

  async function selectGender(option: UserGender) {
    // Tapping the one already chosen does nothing, so a stray tap cannot use up the change.
    if (!(await changeGender(option))) return;
    haptic('success');
    setLook((current) => lookForGender(current, option));
    const label = option === 'male' ? t.male : t.female;
    onToast(lang === 'am' ? `ጾታ፦ ${label}` : `Profile set to ${label}`);
  }

  async function saveLook(next: AvatarLook, nextGender?: UserGender | null, nextName?: string) {
    setLook(next);
    if (nextGender !== undefined && nextGender !== gender) {
      await changeGender(nextGender);
    }
    if (nextName && nextName !== alias) {
      try {
        const saved = await saveMyUsername(nextName);
        setAlias(saved);
        writeAlias(saved);
      } catch {
        onToast(lang === 'am' ? 'ይህ ስም ተይዟል ወይም አልተቀመጠም፤ ምስሉ ግን ተቀምጧል' : 'Avatar saved, but username could not be updated');
        setStudioOpen(false);
        return;
      }
    }
    setStudioOpen(false);
    onToast(lang === 'am' ? 'መገለጫና ምስል ተቀምጠዋል' : 'Profile & avatar saved');
  }

  const copyHandle = async () => {
    try {
      await navigator.clipboard.writeText(name);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
      onToast(lang === 'am' ? 'ስም ተቀድቷል' : 'Anonymous name copied');
      haptic('success');
    } catch {
      onToast(lang === 'am' ? 'መቅዳት አልተቻለም' : 'Could not copy');
      haptic('error');
    }
  };

  return (
    <div className="you-root" style={lookVars}>
      <section className="you-card" aria-label={name}>
        <div className="you-card-aura" aria-hidden="true" />

        <div className="you-card-top">
          <span className="you-kicker">
            <IconShield width={13} height={13} />
            <span>{t.protected}</span>
            <span className="meta-sep" aria-hidden="true">·</span>
            <span>{lang === 'am' ? theme.am : theme.en}</span>
          </span>
          {gender && (
            <span className="you-gender-pill" data-gender={gender}>
              {gender === 'male' ? <IconMale width={12} height={12} /> : <IconFemale width={12} height={12} />}
              <span>{gender === 'male' ? t.male : t.female}</span>
            </span>
          )}
        </div>

        <div className="you-identity">
          <div className="you-avatar-holder">
            <button
              type="button"
              className="avatar-btn-trigger"
              aria-label={t.studio}
              onClick={() => {
                haptic('tap');
                setStudioOpen(true);
              }}
            >
              <UserAvatar look={look} size="xl" gender={gender} animated />
            </button>
            <button
              type="button"
              className="you-avatar-badge"
              aria-label={t.studio}
              onClick={() => {
                haptic('tap');
                setStudioOpen(true);
              }}
            >
              <IconSparkle width={13} height={13} />
            </button>
          </div>

          {editingName ? (
            <form
              className="you-name-form"
              onSubmit={(e) => {
                e.preventDefault();
                saveName();
              }}
            >
              <label className="name-label" htmlFor="alias-input">
                {t.nameLabel}
              </label>
              <div className="you-name-input-row">
                <input
                  id="alias-input"
                  ref={nameRef}
                  className="name-input"
                  value={draft}
                  maxLength={ALIAS_MAX}
                  placeholder={t.namePlaceholder}
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? 'alias-error' : 'alias-hint'}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setEditingName(false);
                  }}
                />
                <button type="button" className="you-dice-btn" onClick={rollNewName} title={t.randomName} aria-label={t.randomName}>
                  <IconSparkle width={15} height={15} />
                </button>
              </div>
              {nameError ? (
                <p className="name-hint name-error" id="alias-error" role="alert">
                    {nameError === 'empty'
                      ? t.errEmpty
                      : nameError === 'taken'
                        ? t.errTaken
                        : nameError === 'unavailable'
                          ? t.errUnavailable
                          : t.errLong}
                </p>
              ) : (
                <p className="name-hint" id="alias-hint">
                    {aliasReady ? t.nameHint : t.nameSyncing}
                </p>
              )}
              <div className="you-edit-gender" role="group" aria-label={t.genderLabel}>
                <span className="name-label">{t.genderLabel}</span>
                <div className="you-gender-seg">
                  <button
                    type="button"
                    className="you-gender-opt"
                    data-gender="male"
                    aria-pressed={gender === 'male'}
                    disabled={savingGender || Boolean(genderLockedNote)}
                    onClick={() => void selectGender('male')}
                  >
                    <IconMale width={13} height={13} />
                    <span>{t.male}</span>
                  </button>
                  <button
                    type="button"
                    className="you-gender-opt"
                    data-gender="female"
                    aria-pressed={gender === 'female'}
                    disabled={savingGender || Boolean(genderLockedNote)}
                    onClick={() => void selectGender('female')}
                  >
                    <IconFemale width={13} height={13} />
                    <span>{t.female}</span>
                  </button>
                </div>
              </div>
              <div className="you-name-actions">
                <button type="button" className="you-btn-ghost" onClick={() => setEditingName(false)}>
                  {t.cancel}
                </button>
                <button type="submit" className="you-btn-primary" disabled={savingName || !aliasReady}>
                  <IconCheck width={14} height={14} />
                  <span>{t.save}</span>
                </button>
              </div>
            </form>
          ) : (
            <>
              <h1 className="you-display-name">{name}</h1>
              <button
                type="button"
                className="you-handle-btn"
                onClick={() => void copyHandle()}
                aria-label={`${handle} — ${lang === 'am' ? 'ቅዳ' : 'Copy'}`}
              >
                <code>{handle}</code>
                {copied ? <IconCheck width={12} height={12} /> : <IconCopy width={12} height={12} />}
              </button>
              <p className="you-subline">
                <span>{t.joined}</span>
                {tgUser?.username && (
                  <>
                    <span className="meta-sep" aria-hidden="true">·</span>
                    <span>@{tgUser.username} ({lang === 'am' ? 'ድብቅ' : 'private'})</span>
                  </>
                )}
              </p>

              <div className="you-toolbar" role="group" aria-label={t.nameLabel}>
                <button type="button" className="you-tool-btn" onClick={startNameEdit}>
                  <IconPencil width={14} height={14} />
                  <span>{t.editName}</span>
                </button>
                <button type="button" className="you-tool-btn" onClick={shuffleIdentity}>
                  <IconShuffle width={14} height={14} />
                  <span>{t.shuffle}</span>
                </button>
                <button
                  type="button"
                  className="you-tool-btn you-tool-btn-accent"
                  onClick={() => {
                    haptic('tap');
                    setStudioOpen(true);
                  }}
                >
                  <IconSparkle width={14} height={14} />
                  <span>{t.studio}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <div className="you-metrics">
        <button
          type="button"
          className="you-metric"
          onClick={() => {
            haptic('tap');
            setMyPosts(readOwnConfessions());
            setMineOpen(true);
          }}
        >
          <b>{myPosts.length}</b>
          <span>{t.sent}</span>
        </button>
        <button
          type="button"
          className="you-metric"
          onClick={() => {
            haptic('tap');
            setMyPosts(readOwnConfessions());
            setMineOpen(true);
          }}
        >
          <b>{pendingCount}</b>
          <span>{t.inReview}</span>
        </button>
        <div className="you-metric">
          <b>{savedCount}</b>
          <span>{t.saved}</span>
        </div>
        <div className="you-metric" data-reactions="true">
          <b>{received ? received.total.toLocaleString() : '–'}</b>
          <span>{t.reactionsMetric}</span>
        </div>
      </div>

      {received && received.total > 0 && (
        <section className="you-reactions" aria-label={t.reactionsCaption}>
          <h2 className="you-reactions-title">{t.reactionsCaption}</h2>
          <ul className="you-reactions-list">
            {reactionMeta
              .filter((meta) => received.byKind[meta.kind] > 0)
              .map((meta) => (
                <li key={meta.kind} className="you-reaction-chip">
                  <ReactionBadge kind={meta.kind} />
                  <b>{received.byKind[meta.kind].toLocaleString()}</b>
                  <span>{lang === 'am' ? meta.am : meta.en}</span>
                </li>
              ))}
          </ul>
        </section>
      )}

      <section className="you-group">
        <h2 className="you-group-title">{t.activityGroup}</h2>
        <div className="you-list">
          <button
            type="button"
            className="you-row"
            onClick={() => {
              haptic('tap');
              setMyPosts(readOwnConfessions());
              setMineOpen(true);
            }}
          >
            <span className="you-row-icon"><IconComment width={17} height={17} /></span>
            <span className="you-row-copy">
              <strong>{t.myConfessions}</strong>
              <small>{t.myConfessionsSub}</small>
            </span>
            <span className="you-row-val">{myPosts.length}</span>
            <IconChevron width={16} height={16} />
          </button>

          <button
            type="button"
            className={`you-row${program.enabled ? '' : ' is-paused'}`}
            onClick={() => {
              haptic('tap');
              setReferralOpen(true);
            }}
          >
            <span className="you-row-icon you-row-icon-invite"><IconShare width={17} height={17} /></span>
            <span className="you-row-copy">
              <strong>{t.invite}</strong>
              <small>{program.enabled ? t.inviteMeta : t.invitePaused}</small>
            </span>
            <span className="you-row-val">
              {program.enabled ? `${referral.points} pts` : (lang === 'am' ? 'ተቆሟል' : 'Paused')}
            </span>
            <IconChevron width={16} height={16} />
          </button>
        </div>
      </section>

      <section className="you-group">
        <h2 className="you-group-title">{t.prefsGroup}</h2>
        <div className="you-list">
          <div className="you-row you-row-static">
            <span className="you-row-icon" data-tone="rose"><IconUser width={17} height={17} /></span>
            <span className="you-row-copy">
              <strong>{t.genderLabel}</strong>
              <small>{genderLockedNote ?? t.genderSub}</small>
            </span>
            <div className="you-gender-seg" role="group" aria-label={t.genderLabel}>
              <button
                type="button"
                className="you-gender-opt"
                data-gender="male"
                aria-pressed={gender === 'male'}
                disabled={savingGender || Boolean(genderLockedNote)}
                onClick={() => void selectGender('male')}
              >
                <IconMale width={13} height={13} />
                <span>{t.male}</span>
              </button>
              <button
                type="button"
                className="you-gender-opt"
                data-gender="female"
                aria-pressed={gender === 'female'}
                disabled={savingGender || Boolean(genderLockedNote)}
                onClick={() => void selectGender('female')}
              >
                <IconFemale width={13} height={13} />
                <span>{t.female}</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            className="you-row"
            onClick={() => {
              haptic('tap');
              onLang(lang === 'en' ? 'am' : 'en');
            }}
          >
            <span className="you-row-icon" data-tone="blue"><IconGlobe width={17} height={17} /></span>
            <span className="you-row-copy">
              <strong>{t.language}</strong>
              <small>{t.languageSub}</small>
            </span>
            <span className="you-row-val">{t.languageVal}</span>
            <IconChevron width={16} height={16} />
          </button>
        </div>
      </section>

      <section className="you-group">
        <h2 className="you-group-title">{t.safetyGroup}</h2>
        <div className="you-list">
          <button
            type="button"
            className="you-row"
            onClick={() => {
              haptic('tap');
              setPrivacyTab('identity');
            }}
          >
            <span className="you-row-icon" data-tone="green"><IconLock width={17} height={17} /></span>
            <span className="you-row-copy">
              <strong>{t.privacy}</strong>
              <small>{t.privacySub}</small>
            </span>
            <span className="you-row-val">{t.privacyVal}</span>
            <IconChevron width={16} height={16} />
          </button>

          <button
            type="button"
            className="you-row"
            onClick={() => {
              haptic('tap');
              setPrivacyTab('rules');
            }}
          >
            <span className="you-row-icon" data-tone="purple"><IconShield width={17} height={17} /></span>
            <span className="you-row-copy">
              <strong>{t.rules}</strong>
              <small>{t.rulesSub}</small>
            </span>
            <IconChevron width={16} height={16} />
          </button>

          {isAdmin && (
            <button
              type="button"
              className="you-row you-row-admin"
              onClick={() => {
                haptic('tap');
                onOpenAdmin();
              }}
            >
              <span className="you-row-icon you-row-icon-admin"><IconShield width={17} height={17} /></span>
              <span className="you-row-copy">
                <strong>{t.admin}</strong>
                <small>{t.adminSub}</small>
              </span>
              <span className="you-row-val">Admin</span>
              <IconChevron width={16} height={16} />
            </button>
          )}
        </div>
      </section>

      <p className="you-footer">{t.footer}</p>

      {referralOpen && (
        <ReferralSheet
          lang={lang}
          onClose={() => {
            setReferralOpen(false);
            setReferral(readReferral());
          }}
          onToast={onToast}
          onProgramChange={(next) => setProgram(next)}
        />
      )}

      {privacyTab && (
        <PrivacySheet
          lang={lang}
          initialTab={privacyTab}
          onClose={() => setPrivacyTab(null)}
          onCleared={() => {
            const nextAlias = ensureAlias();
            setAlias(nextAlias);
            setGender(null);
            setLook(ensureAvatarLook(nextAlias));
            setSavedCount(readSavedIds().length);
            setPrivacyTab(null);
            onToast(lang === 'am' ? 'የአካባቢ ውሂብ ጸድቷል' : 'Local data cleared');
          }}
        />
      )}

      {studioOpen && (
        <AvatarStudio
          lang={lang}
          look={look}
          name={name}
          gender={gender}
          genderLockedNote={genderLockedNote}
          canRename={aliasReady && (!aliasNextChangeAt || Date.parse(aliasNextChangeAt) <= Date.now())}
          onClose={() => setStudioOpen(false)}
          onSave={(nextLook, nextGender, nextName) => void saveLook(nextLook, nextGender, nextName)}
        />
      )}

      {mineOpen && (
        <MyConfessions
          lang={lang}
          onClose={() => {
            setMyPosts(readOwnConfessions());
            setMineOpen(false);
          }}
          onCompose={() => {
            setMineOpen(false);
            onCompose();
          }}
        />
      )}
    </div>
  );
}
