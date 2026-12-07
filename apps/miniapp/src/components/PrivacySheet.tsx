import { useState } from 'react';
import { clearLocalProfile } from '../storage';
import { haptic, useTelegramBack } from '../telegram';
import { IconCheck, IconClose, IconGlobe, IconLock, IconShield } from './Icons';

type Lang = 'en' | 'am';

const copy = {
  en: {
    title: 'Privacy & safety',
    sub: 'How DBU Secret keeps you unknown',
    identity: 'Identity',
    identitySub: 'What every reader can see',
    rules: 'Community rules',
    rulesSub: 'What gets published, what never does',
    shown: 'Visible on your posts',
    never: 'Never shown publicly',
    device: 'Stored on this phone only',
    neverItems: [
      'Your Telegram name, username and phone number',
      'Your Telegram profile photo and real name',
      'The categories and times of what you read',
      'Who reacted to or reported a confession',
    ],
    shownItems: [
      'A nickname and picture made from your anonymous username, so your posts and replies can be recognised as one person’s',
      'The confessions and comments you choose to send',
      'Reactions you tap are counted, not attributed',
    ],
    deviceItems: [
      'Anonymous name and your avatar theme',
      'Your reactions and your comments',
      'Language choice and adult-content setting',
    ],
    clear: 'Clear this device',
    clearHint: 'Removes your local name, avatar, reactions and comments. Published confessions remain public unless an admin removes them.',
    clearConfirm: 'Clear everything?',
    clearBody: 'Your local name, avatar, reactions and comments are deleted. This cannot be undone.',
    cancel: 'Cancel',
    confirm: 'Clear',
    cleared: 'Local data cleared',
    rulesItems: [
      ['No names or identifying details', 'Avoid room numbers, phone numbers, faces and details that identify someone. Report posts that include them.'],
      ['No harassment or threats', 'Criticism of an idea is fine. Targeting a person is not.'],
      ['Nothing illegal or explicit', 'Sexual content involving minors and anything illegal is removed and reported.'],
      ['Do not spam', 'Admins remove spam and posts that break the rules.'],
      ['Report, do not retaliate', 'Use Report on the post. Moderators review every report within the hour.'],
    ],
    staff: 'Moderators only see your confession text and track record — never your Telegram identity.',
    staffAdmins:
      'To keep the community safe, admins can see the Telegram name and @username behind a profile, look up the account, and message you through the bot. Lookups are logged, and none of this is shown to other students.',
    close: 'Close',
  },
  am: {
    title: 'ግላዊነትና ደህንነት',
    sub: 'DBU ምስጢሮች እንዴት ስምዎን እንደሚጠብቅ',
    identity: 'ማንነት',
    identitySub: 'እያንዳንዱ አንባቢ ምን ማየት ይችላል',
    rules: 'የማህበረሰብ ደንቦች',
    rulesSub: 'ምን ይታተማል፣ ምን ፈጽሞ አይታተምም',
    shown: 'በልጥፎችዎ ላይ የሚታየው',
    never: 'በይፋ የማይታየው',
    device: 'በዚህ ስልክ ላይ ብቻ የሚቀመጠው',
    neverItems: [
      'የቴሌግራም ስምዎ፣ ተጠቃሚ ስምዎና ስልክ ቁጥርዎ',
      'የቴሌግራም የመገለጫ ፎቶዎና እውነተኛ ስምዎ',
      'የሚያነቡት ምድብና ሰዓት',
      'ማን ምላሽ እንደሰጠ ወይም እንዳሳወቀ',
    ],
    shownItems: [
      'ከስም-አልባ የተጠቃሚ ስምዎ የተሰራ ቅጽል ስምና ምስል፤ ልጥፎችዎና ምላሾችዎ የአንድ ሰው መሆናቸው ሊታወቅ ይችላል',
      'የላኩት ማሳወቂያዎችና አስተያየቶች',
      'የሚነኩት ምላሽ ይቆጠራል፣ ተጠቃሚው አይታወቅም',
    ],
    deviceItems: [
      'ስም-አልባ ስምና የምስል ቀለምዎ',
      'ምላሾችዎና አስተያየቶችዎ',
      'የቋንቋ ምርጫና የጎልማሳ ይዘት ቅንብር',
    ],
    clear: 'ይህን መሣሪያ አጽዳ',
    clearHint: 'የአካባቢውን ስም፣ ምስል፣ ምላሾችና አስተያየቶች ያስወግዳል። የታተሙ ምስጢሮች አስተዳዳሪ ካላስወገዳቸው በስተቀር ይፋ ሆነው ይቆያሉ።',
    clearConfirm: 'ሁሉንም አጽዳ?',
    clearBody: 'የአካባቢው ስም፣ ምስል፣ ምላሾችና አስተያየቶች ይሰረዛሉ። ይህ መመለስ አይቻልም።',
    cancel: 'ሰርዝ',
    confirm: 'አጽዳ',
    cleared: 'የአካባቢ ውሂብ ጸድቷል',
    rulesItems: [
      ['ስሞችን ወይም መለያ ዝርዝሮችን አትጻፉ', 'የክፍል ቁጥሮችን፣ ስልክ ቁጥሮችን፣ ፊቶችንና ሰውን የሚለዩ ዝርዝሮችን ያስወግዱ። ያሉበትን ልጥፍ አሳውቁ።'],
      ['ስድብና ማስፈራሪያ አይፈቀድም', 'ሀሳብን መተቸት ተፈቅዷል። ሰውን ማነጣጠር ግን አይፈቀድም።'],
      ['ህገ-ወጥ ወይም ጸያፍ ይዘት የለም', 'ከልጆች ጋር የተያያዘ ጸያፍ ይዘትና ህገ-ወጥ ነገር ይወገዳል።'],
      ['ስፓም አይላኩ', 'አስተዳዳሪዎች ስፓምንና ህግ የሚጥሱ ልጥፎችን ያስወግዳሉ።'],
      ['ያሳውቁ፣ አትመልሱ', 'በልጥፉ ላይ "አሳውቅ" ይጠቀሙ። አስተዳዳሪዎች በአንድ ሰዓት ውስጥ ይገመግማሉ።'],
    ],
    staff: 'አወያዮች የሚያዩት የጻፉትንና የልጥፍ ታሪክ ብቻ ነው — የቴሌግራም ማንነትዎን በፍጹም አያዩም።',
    staffAdmins:
      'ማህበረሰቡን ለመጠበቅ አስተዳዳሪዎች ከመገለጫው ጀርባ ያለውን የቴሌግራም ስምና @የተጠቃሚ ስም ማየት፣ መለያውን መፈለግና በቦቱ በኩል መልእክት መላክ ይችላሉ። ፍለጋዎች ይመዘገባሉ፤ ይህ ለሌሎች ተማሪዎች አይታይም።',
    close: 'ዝጋ',
  },
};

export function PrivacySheet({ lang, onClose, onCleared, initialTab = 'identity' }: {
  lang: Lang;
  onClose: () => void;
  onCleared: () => void;
  initialTab?: 'identity' | 'rules';
}) {
  const c = copy[lang];
  const [tab, setTab] = useState<'identity' | 'rules'>(initialTab);
  const [confirming, setConfirming] = useState(false);

  useTelegramBack(true, () => {
    if (confirming) setConfirming(false);
    else onClose();
  });

  const clear = () => {
    clearLocalProfile();
    setConfirming(false);
    haptic('success');
    onCleared();
  };

  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label={c.title}>
      <div className="sheet privacy-sheet">
        <header className="privacy-head">
          <div>
            <h2>{c.title}</h2>
            <p>{c.sub}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label={c.close}>
            <IconClose width={18} height={18} />
          </button>
        </header>

        <div className="privacy-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'identity'} onClick={() => { haptic('tap'); setTab('identity'); }}>
            <IconLock width={14} height={14} /> {c.identity}
          </button>
          <button role="tab" aria-selected={tab === 'rules'} onClick={() => { haptic('tap'); setTab('rules'); }}>
            <IconShield width={14} height={14} /> {c.rules}
          </button>
        </div>

        <div className="sheet-body privacy-body">
          {tab === 'identity' ? (
            <>
              <div className="privacy-banner">
                <IconLock width={16} height={16} />
                <span><strong>{c.staff}</strong> {c.staffAdmins}</span>
              </div>

              <section className="privacy-block">
                <h3>{c.shown}</h3>
                <ul className="privacy-list">
                  {c.shownItems.map((item) => (
                    <li key={item}><IconGlobe width={14} height={14} />{item}</li>
                  ))}
                </ul>
              </section>

              <section className="privacy-block">
                <h3>{c.never}</h3>
                <ul className="privacy-list">
                  {c.neverItems.map((item) => (
                    <li key={item}><IconLock width={14} height={14} />{item}</li>
                  ))}
                </ul>
              </section>

              <section className="privacy-block">
                <h3>{c.device}</h3>
                <ul className="privacy-list">
                  {c.deviceItems.map((item) => (
                    <li key={item}><IconCheck width={14} height={14} />{item}</li>
                  ))}
                </ul>
                <p className="privacy-hint">{c.clearHint}</p>
                <button className="privacy-clear" onClick={() => { haptic('tap'); setConfirming(true); }}>
                  {c.clear}
                </button>
              </section>

              {/* The reaction artwork's licence (CC BY 4.0) asks for this credit. */}
              <p className="privacy-hint">
                Animated emoji by Google (<a href="https://googlefonts.github.io/noto-emoji-animation/" target="_blank" rel="noreferrer">Noto Emoji</a>,{' '}
                <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>)
              </p>

              {confirming && (
                <div className="privacy-confirm" role="alertdialog" aria-label={c.clearConfirm}>
                  <strong>{c.clearConfirm}</strong>
                  <p>{c.clearBody}</p>
                  <div className="confirm-actions">
                    <button className="privacy-cancel" onClick={() => setConfirming(false)}>{c.cancel}</button>
                    <button className="privacy-danger" onClick={clear}>{c.confirm}</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <ol className="privacy-rules">
              {c.rulesItems.map(([title, body], index) => (
                <li key={title}>
                  <span className="privacy-rule-num">{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <b>{title}</b>
                    <p>{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
