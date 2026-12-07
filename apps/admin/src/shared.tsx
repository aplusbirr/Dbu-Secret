/* Small pieces the console's pages share. */

export const API = '/api/v1';

export function relTime(iso: string, am: boolean): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return am ? 'አሁን' : 'now';
  if (mins < 60) return am ? `${mins} ደቂቃ` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return am ? `${hrs} ሰዓት` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return am ? `${days} ቀን` : `${days}d`;
}

/* Rejected and pending posts have no public number; callers hide the badge for those. */
export function padNum(n: number | null | undefined): string {
  return n && n > 0 ? `#${String(n).padStart(4, '0')}` : '—';
}

export function KindBadge({ kind, am }: { kind: 'telegram' | 'web'; am: boolean }) {
  const telegram = kind === 'telegram';
  return (
    <span
      className="user-kind"
      data-kind={kind}
      title={
        telegram
          ? am ? 'በቴሌግራም የተረጋገጠ እውነተኛ መለያ' : 'A real Telegram account, verified by Telegram'
          : am ? 'ከቴሌግራም ውጭ በአሳሽ የገባ፤ ያልተረጋገጠ' : 'Opened in a browser outside Telegram, so not verified'
      }
    >
      {telegram ? (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
      )}
      {telegram ? (am ? 'ቴሌግራም' : 'Telegram') : am ? 'የድር ጎብኚ' : 'Web visitor'}
    </span>
  );
}

export function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '');
  return letters.join('').toUpperCase() || '?';
}

/* Why Telegram would not describe an account, in plain words. */
export const LOOKUP_REASONS: Record<'not_started' | 'blocked' | 'deleted' | 'unavailable', { en: string; am: string }> = {
  not_started: {
    en: 'Telegram only shares a profile with bots the person has started, and this person hasn’t started the bot. It is still a real, verified Telegram account.',
    am: 'ቴሌግራም መገለጫን የሚያጋራው ሰውየው ለጀመረው ቦት ብቻ ነው፤ ይህ ሰው ቦቱን አልጀመረም። ቢሆንም እውነተኛና የተረጋገጠ የቴሌግራም መለያ ነው።',
  },
  blocked: {
    en: 'This person blocked the bot, so Telegram no longer shares their profile.',
    am: 'ይህ ሰው ቦቱን አግዶታል፤ ስለዚህ ቴሌግራም መገለጫውን አያጋራም።',
  },
  deleted: {
    en: 'This Telegram account has been deleted.',
    am: 'ይህ የቴሌግራም መለያ ተሰርዟል።',
  },
  unavailable: {
    en: 'Telegram didn’t answer. Try again in a moment.',
    am: 'ቴሌግራም ምላሽ አልሰጠም። ትንሽ ቆይተው እንደገና ይሞክሩ።',
  },
};

/* Shared search input bar used across every Admin console section. */
export function AdminSearchField({
  id,
  value,
  onChange,
  placeholder,
  ariaLabel,
  clearLabel = 'Clear',
  maxLength = 64,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  ariaLabel?: string;
  clearLabel?: string;
  maxLength?: number;
}) {
  return (
    <div className="mod-search admin-search-field">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
      <input
        id={id}
        type="search"
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        autoComplete="off"
      />
      {value && (
        <button
          type="button"
          className="admin-search-clear"
          aria-label={clearLabel}
          onClick={() => onChange('')}
        >
          ✕
        </button>
      )}
    </div>
  );
}
