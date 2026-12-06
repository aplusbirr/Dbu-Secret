/*
 * The Auto-post page: one switch that decides whether confessions sent in Telegram go live at once (On)
 * or wait in the Queue for an admin to approve them (Off). Confessions sent from a browser always wait.
 * The page only shows the setting; the console loads it and saves changes (GET/PUT /staff/publishing).
 */

type Lang = 'en' | 'am';

export const AUTO_POST_COPY = {
  en: {
    title: 'Auto-post',
    on: 'On',
    off: 'Off',
    summaryOn: 'Confessions sent in Telegram go live at once, and admins can still remove them. Confessions sent from a browser still wait for approval.',
    summaryOff: 'Every confession waits for an admin to approve it. Nothing appears in the feed until someone approves it in the Queue.',
    loading: 'Loading the setting…',
    saving: 'Saving…',
    flowTitle: 'What happens to a new confession',
    fromTelegram: 'Sent in Telegram',
    fromTelegramHint: 'The bot or the Mini App',
    fromBrowser: 'Sent from a browser',
    fromBrowserHint: 'The Mini App opened outside Telegram',
    waits: 'Waits for approval',
    goesLive: 'Goes live at once',
    alerts: 'Admins get a Telegram alert for every new confession; while it waits, the alert has Approve and Reject buttons.',
    waitingNote: 'Turning Auto-post on does not publish confessions that are already waiting. Approve or reject those in the Queue.',
    auditNote: 'Only admins can change this. Each change is saved in the audit log.',
    confirmOn: 'Turn on Auto-post? Confessions sent in Telegram will go live without an admin checking them first.',
    savedOn: 'Auto-post is on',
    savedOff: 'Auto-post is off',
    lineOn: 'Auto-post is on: Telegram posts go live at once; browser posts wait here.',
    lineOff: 'Auto-post is off: every confession waits here for approval.',
  },
  am: {
    title: 'ራስ-ሰር ማተም',
    on: 'በርቷል',
    off: 'ጠፍቷል',
    summaryOn: 'በቴሌግራም የተላኩ ኑዛዜዎች ወዲያውኑ ይታተማሉ፤ አስተዳዳሪዎች አሁንም ሊያስወግዷቸው ይችላሉ። ከአሳሽ የተላኩት ግን ማጽደቅ ይጠብቃሉ።',
    summaryOff: 'እያንዳንዱ ኑዛዜ አስተዳዳሪ እስኪያጸድቀው ይጠብቃል። በሰልፉ ውስጥ እስኪጸድቅ ድረስ ምንም ነገር አይታይም።',
    loading: 'ቅንብሩ በመጫን ላይ…',
    saving: 'በማስቀመጥ ላይ…',
    flowTitle: 'አዲስ ኑዛዜ ምን ይሆናል',
    fromTelegram: 'በቴሌግራም የተላከ',
    fromTelegramHint: 'ቦቱ ወይም ሚኒ አፑ',
    fromBrowser: 'ከአሳሽ የተላከ',
    fromBrowserHint: 'ከቴሌግራም ውጭ የተከፈተው ሚኒ አፕ',
    waits: 'ማጽደቅ ይጠብቃል',
    goesLive: 'ወዲያውኑ ይታተማል',
    alerts: 'ለእያንዳንዱ አዲስ ኑዛዜ አስተዳዳሪዎች የቴሌግራም ማሳወቂያ ይደርሳቸዋል፤ ኑዛዜው በመጠበቅ ላይ እያለ ማሳወቂያው የማጽደቂያና ውድቅ ማድረጊያ ቁልፎች አሉት።',
    waitingNote: 'ራስ-ሰር ማተምን ማብራት በመጠበቅ ላይ ያሉትን ኑዛዜዎች አያትምም። እነሱን በሰልፉ ውስጥ ያጽድቁ ወይም ውድቅ ያድርጉ።',
    auditNote: 'ይህን መቀየር የሚችሉት አስተዳዳሪዎች ብቻ ናቸው። እያንዳንዱ ለውጥ በኦዲት መዝገብ ይቀመጣል።',
    confirmOn: 'ራስ-ሰር ማተም ይብራ? በቴሌግራም የተላኩ ኑዛዜዎች አስተዳዳሪ ሳያያቸው ይታተማሉ።',
    savedOn: 'ራስ-ሰር ማተም በርቷል',
    savedOff: 'ራስ-ሰር ማተም ጠፍቷል',
    lineOn: 'ራስ-ሰር ማተም በርቷል፦ የቴሌግራም ልጥፎች ወዲያውኑ ይታተማሉ፤ የአሳሽ ልጥፎች እዚህ ይጠብቃሉ።',
    lineOff: 'ራስ-ሰር ማተም ጠፍቷል፦ እያንዳንዱ ኑዛዜ ለማጽደቅ እዚህ ይጠብቃል።',
  },
} satisfies Record<Lang, Record<string, string>>;

/** The Queue's reminder of where new confessions go. */
export function autoPostLine(autoPublish: boolean, lang: Lang): string {
  const t = AUTO_POST_COPY[lang];
  return autoPublish ? t.lineOn : t.lineOff;
}

export interface AutoPostSectionProps {
  lang: Lang;
  /** null until the setting has loaded. */
  autoPublish: boolean | null;
  saving: boolean;
  error: string | null;
  onChange: (next: boolean) => void;
}

export function AutoPostSection({ lang, autoPublish, saving, error, onChange }: AutoPostSectionProps) {
  const t = AUTO_POST_COPY[lang];
  const errorLine = error ? <p className="autopost-error" role="alert">{error}</p> : null;

  if (autoPublish === null) {
    return errorLine ?? <div className="admin-empty" role="status">{t.loading}</div>;
  }

  const outcome = (live: boolean) => (
    <span className="autopost-outcome" data-live={live}>{live ? t.goesLive : t.waits}</span>
  );

  return (
    <div className="autopost" data-on={autoPublish}>
      <div className="autopost-head">
        <div className="autopost-state">
          <span className="autopost-name">{t.title}</span>
          <span className="autopost-pill" data-on={autoPublish}>{autoPublish ? t.on : t.off}</span>
          {saving && <span className="autopost-saving" role="status">{t.saving}</span>}
        </div>
        <button
          type="button"
          role="switch"
          className="autopost-switch"
          aria-checked={autoPublish}
          aria-label={t.title}
          disabled={saving}
          onClick={() => onChange(!autoPublish)}
        >
          <span className="autopost-thumb" aria-hidden="true" />
        </button>
      </div>

      <p className="autopost-summary">{autoPublish ? t.summaryOn : t.summaryOff}</p>
      {errorLine}

      <div className="autopost-flow">
        <h3>{t.flowTitle}</h3>
        <ul>
          <li>
            <span className="autopost-source">
              <b>{t.fromTelegram}</b>
              <small>{t.fromTelegramHint}</small>
            </span>
            {outcome(autoPublish)}
          </li>
          <li>
            <span className="autopost-source">
              <b>{t.fromBrowser}</b>
              <small>{t.fromBrowserHint}</small>
            </span>
            {outcome(false)}
          </li>
        </ul>
      </div>

      <ul className="autopost-notes">
        <li>{t.alerts}</li>
        <li>{t.waitingNote}</li>
        <li>{t.auditNote}</li>
      </ul>
    </div>
  );
}
