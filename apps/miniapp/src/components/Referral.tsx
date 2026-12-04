import { useEffect, useState } from 'react';
import { haptic, inTelegram, useTelegramBack, webApp } from '../telegram';
import {
  applyInvite,
  captureIncomingReferral,
  claimReward,
  confirmFriend,
  inviteLink,
  inviteMessage,
  inviteText,
  readProgram,
  readReferral,
  recordShare,
  REFERRAL_TIERS,
  subscribeToProgram,
  tierFor,
  type Lang,
  type ReferralProgram,
  type ReferralState,
} from '../referral';
import { IconCheck, IconClose, IconCopy, IconLink, IconLock, IconSend, IconShare, IconSparkle } from './Icons';

interface Props {
  lang: Lang;
  onClose: () => void;
  onToast: (message: string) => void;
  onProgramChange: (program: ReferralProgram) => void;
}

const copy = {
  en: {
    eyebrow: 'Grow the commons',
    title: 'Invite friends',
    sub: 'One quiet link. Points, badges and a reward — no names.',
    pausedTitle: 'Referrals are paused',
    pausedBody: 'A moderator has turned the invite programme off. Your points and code are kept; check back soon.',
    yourCode: 'Your invite code',
    codeHint: 'Friends type this code on the Invite screen, or open the app through your link.',
    copyCode: 'Copy code',
    copyLink: 'Copy link',
    share: 'Share invite',
    copied: 'Invite code copied',
    copiedShort: 'Copied',
    linkCopied: 'Invite link copied',
    inviteLinkLabel: 'Your invite link',
    inviteLinkHint: 'Opening it applies your code automatically.',
    shared: 'Invite ready to send',
    ladderStart: 'Start',
    ladderAt: (n: number) => `${n} ${n === 1 ? 'friend' : 'friends'}`,
    nextUp: 'Next up',
    points: 'points',
    pointsSub: (p: number) => `+${p} per confirmed friend`,
    badge: 'Your badge',
    links: 'Links shared',
    joined: 'Friends joined',
    reward: 'Your reward',
    rewardAt: (n: number) => `At ${n} confirmed friends`,
    badgeNext: (n: number, tier: string) => `${n} more ${n === 1 ? 'friend' : 'friends'} to ${tier}`,
    badgeTop: 'Top badge reached',
    rewardReady: 'Ready to claim',
    rewardClaimed: 'Claimed',
    claim: 'Claim reward',
    claimedToast: 'Reward claimed — staff review is now prioritised for you',
    how: 'How it works',
    steps: [
      ['Share your code', 'Send it to one friend you trust, or paste it in a class group.'],
      ['They join quietly', 'They open the Mini App and apply your code on this screen.'],
      ['You confirm them', 'Add their code below so it counts on your account.'],
      ['Earn and climb', 'Every confirmed friend adds points, lifts your badge and moves the reward closer.'],
    ],
    confirm: 'Confirm a friend',
    confirmHint: 'Ask your friend for their code after they join, then add it here. Each code counts once.',
    placeholder: 'DBU-XXXXX',
    add: 'Add friend',
    confirmedNone: 'No confirmed friends yet.',
    confirmedList: (n: number) => `${n} confirmed`,
    enter: "Joined with a friend's code?",
    enterHint: 'Apply their code once and you both get the join bonus.',
    apply: 'Apply code',
    applied: (code: string) => `Invite applied · ${code}`,
    pointsGained: (n: number) => `+${n} points`,
    errors: {
      invalid: 'That code is not complete. It looks like DBU-4K7Q2.',
      own: 'That is your own code — send it to a friend instead.',
      already: 'That code is already counted.',
    },
    note: 'Points, codes and confirmations stay on this phone until campus accounts are linked. Nothing here is published or linked to your Telegram name.',
    close: 'Close',
  },
  am: {
    eyebrow: 'ማህበረሰቡን አሳድግ',
    title: 'ጓደኞችን ጋብዝ',
    sub: 'አንድ ጸጥተኛ አገናኝ። ነጥብ፣ ባጅና ሽልማት — ስም የለም።',
    pausedTitle: 'ግብዣዎች ተቆመዋል',
    pausedBody: 'ገምጋሚው የግብዣ ፕሮግራሙን አጥፍቷል። ነጥቦችዎና ኮድዎ ተቀምጠዋል፤ በቅርቡ ይመልከቱ።',
    yourCode: 'የእርስዎ የግብዣ ኮድ',
    codeHint: 'ጓደኞች ይህን ኮድ በግብዣ ገጹ ላይ ያስገባሉ፣ ወይም በአገናኝዎ በኩል ይከፍታሉ።',
    copyCode: 'ኮድ ቅዳ',
    copyLink: 'አገናኝ ቅዳ',
    share: 'ግብዣ አጋራ',
    copied: 'የግብዣ ኮድ ተቀድቷል',
    copiedShort: 'ተቀድቷል',
    linkCopied: 'የግብዣ አገናኝ ተቀድቷል',
    inviteLinkLabel: 'የእርስዎ የግብዣ አገናኝ',
    inviteLinkHint: 'ሲከፈት ኮድዎን በራስሰር ይተገብራል።',
    shared: 'ግብዣው ለመላክ ዝግጁ ነው',
    ladderStart: 'መጀመሪያ',
    ladderAt: (n: number) => `${n} ጓደኛ`,
    nextUp: 'ቀጣይ',
    points: 'ነጥብ',
    pointsSub: (p: number) => `ለእያንዳንዱ የተረጋገጠ ጓደኛ +${p}`,
    badge: 'የእርስዎ ባጅ',
    links: 'የተጋሩ አገናኞች',
    joined: 'የተቀላቀሉ ጓደኞች',
    reward: 'የእርስዎ ሽልማት',
    rewardAt: (n: number) => `በ${n} የተረጋገጡ ጓደኞች`,
    badgeNext: (n: number, tier: string) => `ወደ ${tier} ${n} ጓደኛ ቀርቷል`,
    badgeTop: 'ከፍተኛው ባጅ ላይ ነዎት',
    rewardReady: 'ለመውሰድ ዝግጁ',
    rewardClaimed: 'ተወስዷል',
    claim: 'ሽልማት ውሰድ',
    claimedToast: 'ሽልማቱ ተወስዷል — የሰራተኛ ግምገማ ለእርስዎ ቅድሚያ ይሰጣል',
    how: 'እንዴት እንደሚሰራ',
    steps: [
      ['ኮድዎን ያጋሩ', 'ለሚያምኑት አንድ ጓደኛ ይላኩት፣ ወይም በክፍል ቡድን ውስጥ ይለጥፉት።'],
      ['በጸጥታ ይቀላቀላሉ', 'ሚኒ አፕን ከፍተው ኮድዎን በዚህ ገጽ ላይ ያስገባሉ።'],
      ['እርስዎ ያረጋግጡ', 'ከዚህ በታች ኮዳቸውን ያክሉ፤ በመለያዎ ላይ ይቆጠራል።'],
      ['ያግኙና ያድጉ', 'እያንዳንዱ የተረጋገጠ ጓደኛ ነጥብ ይጨምራል፣ ባጅዎን ያነሳል፣ ሽልማቱን ያቀርባል።'],
    ],
    confirm: 'ጓደኛ አረጋግጥ',
    confirmHint: 'ጓደኛዎ ከተቀላቀለ በኋላ ኮዳቸውን ይጠይቁና እዚህ ያክሉ። እያንዳንዱ ኮድ አንድ ጊዜ ብቻ ይቆጠራል።',
    placeholder: 'DBU-XXXXX',
    add: 'ጓደኛ አክል',
    confirmedNone: 'እስካሁን የተረጋገጠ ጓደኛ የለም።',
    confirmedList: (n: number) => `${n} ተረጋግጧል`,
    enter: 'በጓደኛ ኮድ ተቀላቅለዋል?',
    enterHint: 'ኮዳቸውን አንድ ጊዜ ያስገቡ፤ ሁለታችሁም የመቀላቀል ጉርሻ ታገኛላችሁ።',
    apply: 'ኮድ አስገባ',
    applied: (code: string) => `ግብዣ ተተግብሯል · ${code}`,
    pointsGained: (n: number) => `+${n} ነጥብ`,
    errors: {
      invalid: 'ኮዱ ሙሉ አይደለም። እንደ DBU-4K7Q2 ይመስላል።',
      own: 'ይህ የእርስዎ ኮድ ነው — ለጓደኛዎ ይላኩት።',
      already: 'ይህ ኮድ አስቀድሞ ተቆጥሯል።',
    },
    note: 'ነጥቦች፣ ኮዶችና ማረጋገጫዎች የካምፓስ መለያ እስኪገናኝ ድረስ በዚህ ስልክ ላይ ይቆያሉ። እዚህ ያለው ነገር አይታተምም፣ ከቴሌግራም ስምዎ ጋር አይገናኝም።',
    close: 'ዘጋ',
  },
};

function copyWithFallback(value: string): boolean {
  try {
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(field);
    return ok;
  } catch {
    return false;
  }
}

export function ReferralSheet({ lang, onClose, onToast, onProgramChange }: Props) {
  const c = copy[lang];
  const [program, setProgram] = useState<ReferralProgram>(() => readProgram());
  const [state, setState] = useState<ReferralState>(() => {
    captureIncomingReferral();
    return readReferral();
  });
  const [friendCode, setFriendCode] = useState('');
  const [friendError, setFriendError] = useState<'invalid' | 'own' | 'already' | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<'invalid' | 'own' | 'already' | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useTelegramBack(true, onClose);

  useEffect(
    () =>
      subscribeToProgram(() => {
        const fresh = readProgram();
        setProgram(fresh);
        onProgramChange(fresh);
        setState(readReferral());
      }),
    [onProgramChange],
  );

  const tierName = (tier: { en: string; am: string }) => (lang === 'am' ? tier.am : tier.en);
  const rewardName = lang === 'am' ? program.rewardAm : program.rewardEn;
  const { current, next } = tierFor(state.confirmed.length);
  const joined = state.confirmed.length;
  const rewardProgress = Math.min(1, joined / program.rewardAt);
  const rewardReady = joined >= program.rewardAt;
  const claimed = Boolean(state.claimedAt);

  const share = () => {
    haptic('tap');
    const text = inviteText(state.code, lang);
    if (inTelegram && webApp?.openTelegramLink) {
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(inviteLink(state.code))}&text=${encodeURIComponent(inviteMessage(state.code, lang))}`;
      webApp.openTelegramLink(shareUrl);
    } else if (navigator.share) {
      void navigator.share({ text }).catch(() => onToast(text));
    } else {
      onToast(c.shared);
    }
    if (program.enabled) setState(recordShare());
  };

  const copyValue = (value: string, kind: 'code' | 'link', message: string) => {
    haptic('success');
    setCopied(kind);
    onToast(message);
    const write = navigator.clipboard?.writeText(value);
    if (write) write.then(() => haptic('success')).catch(() => copyWithFallback(value));
    else copyWithFallback(value);
  };

  const copyCode = () => void copyValue(state.code, 'code', c.copied);
  const copyLink = () => void copyValue(inviteLink(state.code), 'link', c.linkCopied);

  const addFriend = () => {
    const result = confirmFriend(friendCode);
    if (!result.ok) {
      haptic('error');
      setFriendError(result.reason);
      return;
    }
    haptic('success');
    setFriendError(null);
    setFriendCode('');
    setState(result.state);
    onToast(c.pointsGained(result.points));
  };

  const useJoinCode = () => {
    const result = applyInvite(joinCode);
    if (!result.ok) {
      haptic('error');
      setJoinError(result.reason);
      return;
    }
    haptic('success');
    setJoinError(null);
    setJoinCode('');
    setState(result.state);
    onToast(c.applied(result.state.via ?? ''));
  };

  const claim = () => {
    haptic('success');
    const next = claimReward(program);
    setState(next);
    onToast(c.claimedToast);
  };

  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label={c.title}>
      <div className="sheet referral-sheet">
        <header className="privacy-head referral-head">
          <div>
            <p className="ref-eyebrow">{c.eyebrow}</p>
            <h2>{c.title}</h2>
            <p>{c.sub}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label={c.close}>
            <IconClose width={18} height={18} />
          </button>
        </header>

        <div className="sheet-body ref-body">
          {!program.enabled ? (
            <section className="ref-paused" role="status">
              <span className="ref-paused-icon"><IconLock width={18} height={18} /></span>
              <div>
                <h3>{c.pausedTitle}</h3>
                <p>{c.pausedBody}</p>
              </div>
            </section>
          ) : (
            <>
              <section className="ref-hero">
                <div className="ref-hero-glow" aria-hidden="true" />
                <div className="ref-hero-top">
                  <span className="ref-tag"><IconSparkle width={14} height={14} /> {c.yourCode}</span>
                  <span className="ref-tier-pill"><i className="ref-tier-mark">{current.mark}</i> {tierName(current)}</span>
                </div>
                <div className="ref-code" aria-live="polite">{state.code}</div>
                <p className="ref-hint">{c.codeHint}</p>
                <button
                  type="button"
                  className={`ref-linkrow${copied === 'link' ? ' is-copied' : ''}`}
                  onClick={() => void copyLink()}
                  aria-label={copied === 'link' ? c.linkCopied : `${c.copyLink}: ${inviteLink(state.code)}`}
                >
                  <span className="ref-linkrow-icon" aria-hidden="true">
                    {copied === 'link' ? <IconCheck width={15} height={15} /> : <IconLink width={15} height={15} />}
                  </span>
                  <span className="ref-linkrow-text">
                    <small>{c.inviteLinkLabel}</small>
                    <b dir="ltr">{inviteLink(state.code).replace(/^https?:\/\//, '')}</b>
                  </span>
                  <span className="ref-linkrow-action" aria-live="polite">
                    {copied === 'link' ? c.copiedShort : c.copyLink}
                  </span>
                </button>
                <p className="ref-linkhint">{c.inviteLinkHint}</p>
                <div className="ref-actions">
                  <button
                    className={`ref-btn ref-btn-ghost${copied === 'code' ? ' is-copied' : ''}`}
                    onClick={() => void copyCode()}
                    aria-label={copied === 'code' ? c.copied : c.copyCode}
                    aria-live="polite"
                  >
                    {copied === 'code' ? <IconCheck width={16} height={16} /> : <IconCopy width={16} height={16} />}
                    {copied === 'code' ? c.copiedShort : c.copyCode}
                  </button>
                  <button className="ref-btn ref-btn-primary" onClick={share}>
                    <IconShare width={16} height={16} /> {c.share}
                  </button>
                </div>
              </section>

              <section className="ref-points" aria-live="polite">
                <div className="ref-points-main">
                  <b>{state.points}</b>
                  <span>{c.points}</span>
                  <small>{c.pointsSub(program.pointsPerReferral)}</small>
                </div>
                <div className="ref-stats ref-stats-inline">
                  <div className="ref-stat">
                    <b>{state.shares}</b>
                    <span>{c.links}</span>
                  </div>
                  <div className="ref-stat ref-stat-on">
                    <b>{joined}</b>
                    <span>{c.joined}</span>
                  </div>
                </div>
              </section>

              <section className="ref-block ref-badge-block">
                <div className="ref-block-head">
                  <h3>{c.badge}</h3>
                  <span className="ref-tier-label">{tierName(current)}</span>
                </div>
                <div className="ref-progress-track">
                  <div
                    className="ref-progress-fill"
                    style={{ width: `${next ? Math.min(100, (joined / next.at) * 100) : 100}%` }}
                  />
                </div>
                <p className="ref-hint">
                  {next ? c.badgeNext(next.at - joined, tierName(next)) : c.badgeTop}
                </p>
                <ol className="ref-ladder" aria-label={c.badge}>
                  {REFERRAL_TIERS.map((tier) => {
                    const reached = joined >= tier.at;
                    const upcoming = next?.at === tier.at;
                    const isCurrent = current.at === tier.at && !upcoming;
                    return (
                      <li
                        key={tier.at}
                        className={`ref-ladder-step${reached ? ' is-reached' : ''}${upcoming ? ' is-next' : ''}${isCurrent ? ' is-current' : ''}`}
                      >
                        <span className="ref-ladder-dot" aria-hidden="true">
                          {reached ? <IconCheck width={15} height={15} /> : tier.mark}
                        </span>
                        <strong>{tierName(tier)}</strong>
                        <small>{tier.at === 0 ? c.ladderStart : c.ladderAt(tier.at)}</small>
                        {upcoming && <em className="ref-ladder-next">{c.nextUp}</em>}
                      </li>
                    );
                  })}
                </ol>
              </section>

              <section className={`ref-reward${rewardReady && !claimed ? ' ref-reward-ready' : ''}`}>
                <div className="ref-reward-head">
                  <span className="ref-tag">{c.reward}</span>
                  <span className={`ref-reward-state${claimed ? ' is-claimed' : rewardReady ? ' is-ready' : ''}`}>
                    {claimed ? <><IconCheck width={13} height={13} /> {c.rewardClaimed}</> : rewardReady ? c.rewardReady : c.rewardAt(program.rewardAt)}
                  </span>
                </div>
                <p className="ref-reward-name">{rewardName}</p>
                <div className="ref-progress-track">
                  <div className="ref-progress-fill" style={{ width: `${rewardProgress * 100}%` }} />
                </div>
                <div className="ref-reward-foot">
                  <span>{Math.min(joined, program.rewardAt)} / {program.rewardAt}</span>
                  {rewardReady && !claimed && (
                    <button className="ref-btn ref-btn-primary ref-btn-sm" onClick={claim}>
                      {c.claim}
                    </button>
                  )}
                </div>
              </section>

              <section className="ref-block">
                <div className="ref-block-head">
                  <h3>{c.confirm}</h3>
                  <span className="ref-tier-label">{c.confirmedList(joined)}</span>
                </div>
                <p className="ref-hint">{c.confirmHint}</p>
                <form
                  className="ref-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    addFriend();
                  }}
                >
                  <input
                    value={friendCode}
                    onChange={(event) => {
                      setFriendCode(event.target.value.toUpperCase());
                      if (friendError) setFriendError(null);
                    }}
                    placeholder={c.placeholder}
                    aria-label={c.confirm}
                    aria-invalid={friendError ? true : undefined}
                    maxLength={12}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="submit" className="ref-btn ref-btn-primary" disabled={friendCode.trim().length < 4}>
                    {c.add}
                  </button>
                </form>
                {friendError && <p className="ref-error" role="alert">{c.errors[friendError]}</p>}
                {!friendError && joined === 0 && <p className="ref-empty">{c.confirmedNone}</p>}
                {joined > 0 && (
                  <ul className="ref-confirmed">
                    {state.confirmed.map((code) => (
                      <li key={code}>
                        <IconCheck width={13} height={13} /> {code}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="ref-block">
                <h3>{c.how}</h3>
                <ol className="ref-steps">
                  {c.steps.map(([title, body], index) => (
                    <li key={title}>
                      <span className="ref-step-num">{index + 1}</span>
                      <span>
                        <strong>{title}</strong>
                        <small>{body}</small>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>

              <section className="ref-block">
                <h3>{c.enter}</h3>
                <p className="ref-hint">{c.enterHint}</p>
                <form
                  className="ref-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    useJoinCode();
                  }}
                >
                  <input
                    value={joinCode}
                    onChange={(event) => {
                      setJoinCode(event.target.value.toUpperCase());
                      if (joinError) setJoinError(null);
                    }}
                    placeholder={c.placeholder}
                    aria-label={c.enter}
                    aria-invalid={joinError ? true : undefined}
                    maxLength={12}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="submit" className="ref-btn ref-btn-primary" disabled={joinCode.trim().length < 4}>
                    {c.apply}
                  </button>
                </form>
                {joinError && <p className="ref-error" role="alert">{c.errors[joinError]}</p>}
                {!joinError && state.via && (
                  <p className="ref-ok"><IconCheck width={14} height={14} /> {state.via}</p>
                )}
              </section>
            </>
          )}

          <p className="ref-note"><IconSend width={13} height={13} /> {c.note}</p>
        </div>
      </div>
    </div>
  );
}
