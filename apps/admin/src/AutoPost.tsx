/*
 * The Auto-post page: one switch that decides whether confessions sent in Telegram go live at once (On)
 * or wait in the Queue for an admin to approve them (Off). Confessions sent from a browser always wait.
 * The page only shows the setting; the console loads it and saves changes (GET/PUT /staff/publishing).
 */
import { useState } from 'react';
import { AdminSearchField, padNum, relTime } from './shared';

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
    searchPlaceholder: 'Search auto-post rules, #number, or confessions…',
    clearSearch: 'Clear search',
    noSearchMatch: 'No auto-post rules or matching confessions found.',
    matchingPostsTitle: 'Matching confessions',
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
    searchPlaceholder: 'የራስ-ሰር ማተም ህጎችን፣ #ቁጥር ወይም ኑዛዜ ፈልግ…',
    clearSearch: 'ፍለጋውን አጽዳ',
    noSearchMatch: 'ከፍለጋዎ ጋር የሚዛመድ ህግ ወይም ኑዛዜ አልተገኘም።',
    matchingPostsTitle: 'ተዛማጅ ኑዛዜዎች',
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

export interface AutoPostActivityItem {
  id: string;
  number?: number | null;
  content: string;
  status: string;
  category?: string | null;
  createdAt: string;
}

export interface AutoPostSectionProps {
  lang: Lang;
  /** null until the setting has loaded. */
  autoPublish: boolean | null;
  saving: boolean;
  error: string | null;
  recentItems?: AutoPostActivityItem[];
  onChange: (next: boolean) => void;
}

export function AutoPostSection({ lang, autoPublish, saving, error, recentItems = [], onChange }: AutoPostSectionProps) {
  const t = AUTO_POST_COPY[lang];
  const am = lang === 'am';
  const [query, setQuery] = useState('');
  const errorLine = error ? <p className="autopost-error" role="alert">{error}</p> : null;

  if (autoPublish === null) {
    return errorLine ?? <div className="admin-empty" role="status">{t.loading}</div>;
  }

  const outcome = (live: boolean) => (
    <span className="autopost-outcome" data-live={live}>{live ? t.goesLive : t.waits}</span>
  );

  const needle = query.trim().toLowerCase();
  const flows = [
    { key: 'telegram', title: t.fromTelegram, hint: t.fromTelegramHint, live: autoPublish },
    { key: 'browser', title: t.fromBrowser, hint: t.fromBrowserHint, live: false },
  ].filter((entry) =>
    !needle || `${entry.title} ${entry.hint} ${entry.live ? t.goesLive : t.waits}`.toLowerCase().includes(needle),
  );
  const notes = [t.alerts, t.waitingNote, t.auditNote].filter((note) => !needle || note.toLowerCase().includes(needle));
  const matchedItems = !needle
    ? []
    : recentItems.filter((item) => {
        const hay = [
          item.number ? padNum(item.number) : '',
          item.number ? String(item.number) : '',
          item.content,
          item.category ?? '',
          item.status,
        ].join(' ').toLowerCase();
        return hay.includes(needle);
      }).slice(0, 12);

  return (
    <div className="autopost" data-on={autoPublish}>
      <div className="admin-section-search">
        <AdminSearchField
          value={query}
          onChange={setQuery}
          placeholder={t.searchPlaceholder}
          clearLabel={t.clearSearch}
        />
      </div>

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

      {needle && flows.length === 0 && notes.length === 0 && matchedItems.length === 0 && (
        <div className="admin-empty">{t.noSearchMatch}</div>
      )}

      {flows.length > 0 && (
        <div className="autopost-flow">
          <h3>{t.flowTitle}</h3>
          <ul>
            {flows.map((entry) => (
              <li key={entry.key}>
                <span className="autopost-source">
                  <b>{entry.title}</b>
                  <small>{entry.hint}</small>
                </span>
                {outcome(entry.live)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {notes.length > 0 && (
        <ul className="autopost-notes">
          {notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      )}

      {matchedItems.length > 0 && (
        <div className="autopost-flow">
          <h3>{t.matchingPostsTitle} ({matchedItems.length})</h3>
          <ul className="cleanup-preview-list">
            {matchedItems.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.number ? padNum(item.number) : item.id.slice(0, 8)}</strong>
                  <span>{relTime(item.createdAt, am)} · {item.status}{item.category ? ` · ${item.category}` : ''}</span>
                </div>
                <p>{item.content || '—'}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
