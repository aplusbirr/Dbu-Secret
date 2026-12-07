import { useCallback, useEffect, useState } from 'react';
import { API, AdminSearchField } from './shared';

type Lang = 'en' | 'am';
type CleanupStatus = 'all' | 'pending' | 'under_review' | 'revision_requested' | 'approved' | 'rejected' | 'published';
type CleanupSource = 'all' | 'telegram' | 'web';

interface CleanupFilters {
  status: CleanupStatus;
  source: CleanupSource;
  category: string;
  search: string;
  month: string;
  from: string;
  to: string;
}

interface CleanupItem {
  id: string;
  confessionNumber: number | null;
  status: string;
  content: string;
  createdAt: string;
  category: { nameEn: string; nameAm: string } | null;
}

interface CleanupCategory {
  slug: string;
  nameEn: string;
  nameAm: string;
}

interface CleanupPreview {
  count: number;
  items: CleanupItem[];
  categories: CleanupCategory[];
}

const INITIAL_FILTERS: CleanupFilters = {
  status: 'published',
  source: 'all',
  category: 'all',
  search: '',
  month: '',
  from: '',
  to: '',
};

const STATUS_OPTIONS: { value: CleanupStatus; en: string; am: string }[] = [
  { value: 'all', en: 'All active statuses', am: 'ሁሉም ያልተወገዱ' },
  { value: 'published', en: 'Published', am: 'የታተሙ' },
  { value: 'pending', en: 'Pending', am: 'በመጠበቅ ላይ' },
  { value: 'under_review', en: 'Under review', am: 'በግምገማ ላይ' },
  { value: 'revision_requested', en: 'Revision requested', am: 'ማስተካከያ የተጠየቀ' },
  { value: 'approved', en: 'Approved', am: 'የጸደቁ' },
  { value: 'rejected', en: 'Rejected', am: 'ውድቅ የተደረጉ' },
];

function dateLabel(value: string, am: boolean): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(am ? 'am-ET' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function CleanupSection({
  token,
  lang,
  onUnauthorized,
}: {
  token: string;
  lang: Lang;
  onUnauthorized: () => void;
}) {
  const am = lang === 'am';
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [categories, setCategories] = useState<CleanupCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadPreview = useCallback(async (nextFilters: CleanupFilters) => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    const params = new URLSearchParams();
    params.set('status', nextFilters.status);
    params.set('source', nextFilters.source);
    if (nextFilters.search.trim()) params.set('search', nextFilters.search.trim());
    if (nextFilters.category !== 'all') params.set('category', nextFilters.category);
    if (nextFilters.month) params.set('month', nextFilters.month);
    if (nextFilters.from) params.set('from', nextFilters.from);
    if (nextFilters.to) params.set('to', nextFilters.to);
    try {
      const response = await fetch(`${API}/staff/confessions/cleanup/preview?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json().catch(() => null);
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok || !body) throw new Error(body?.error?.message ?? `Preview failed (${response.status})`);
      const nextPreview = body as CleanupPreview;
      setPreview(nextPreview);
      setCategories(nextPreview.categories);
      setConfirmation('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not preview matching confessions.');
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized, token]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPreview(filters);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [filters, loadPreview]);

  const updateFilter = (key: keyof CleanupFilters, value: string) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'month' && value) {
        next.from = '';
        next.to = '';
      } else if ((key === 'from' || key === 'to') && value) {
        next.month = '';
      }
      return next;
    });
    setPreview(null);
    setConfirmation('');
    setError(null);
    setSuccess(null);
  };

  const removeMatches = async () => {
    if (!preview || preview.count < 1 || confirmation !== `REMOVE ${preview.count}`) return;
    setRemoving(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`${API}/staff/confessions/cleanup/remove`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          filters,
          expectedCount: preview.count,
          confirmation,
        }),
      });
      const body = await response.json().catch(() => null);
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok || !body) throw new Error(body?.error?.message ?? `Removal failed (${response.status})`);
      await loadPreview(filters);
      setSuccess(am ? `${body.removed} ኑዛዜዎች ከህዝብ እይታ ተወግደዋል።` : `${body.removed} confessions removed from public view.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not remove matching confessions.');
      setPreview(null);
    } finally {
      setRemoving(false);
    }
  };

  const statusLabel = (status: string) =>
    STATUS_OPTIONS.find((option) => option.value === status)?.[am ? 'am' : 'en'] ?? status.replace(/_/g, ' ');

  return (
    <section className="admin-card cleanup-card">
      <div className="admin-card-head">
        <div>
          <h2>{am ? 'በብዛት ማስወገድ' : 'Bulk confession cleanup'}</h2>
          <span>
            {am
              ? 'በቁጥር ወይም በቃላት ይፈልጉ፤ በቀን፣ ወር፣ ሁኔታ፣ ርዕስ ወይም ምንጭ ያጣሩ። ልጥፎች ከህዝብ እይታ ይወገዳሉ፤ የኦዲት ታሪክ ይቀመጣል።'
              : 'Search by number or keywords, then filter by date, month, status, topic, or source. Posts leave public view; audit history is retained.'}
          </span>
        </div>
      </div>

      <div className="cleanup-warning" role="note">
        <strong>{am ? 'ማስጠንቀቂያ' : 'Important'}</strong>
        <span>
          {am
            ? 'ይህ ተግባር ልጥፎችን ከህዝብ ይደብቃል እና ተዛማጅ ክፍት ሪፖርቶችን ይፈታል። መዝገቦቹ ለኦዲት ይቀመጣሉ።'
            : 'This hides matching posts from public feeds and resolves their open reports. Records remain available for audit.'}
        </span>
      </div>

      <div className="cleanup-filters">
        <div className="field cleanup-search-field">
          <span>{am ? 'ኑዛዜ ፈልግ' : 'Search confessions'}</span>
          <AdminSearchField
            value={filters.search}
            maxLength={100}
            placeholder={am ? '#0006 ወይም ከኑዛዜው ቃላት' : '#0006 or words from the confession'}
            clearLabel={am ? 'ፍለጋውን አጽዳ' : 'Clear search'}
            onChange={(next) => updateFilter('search', next)}
          />
          <small className="cleanup-search-hint">
            {am ? 'ቁጥር ለመፈለግ #0006 ይጠቀሙ፤ ለቃላት ደግሞ ከኑዛዜው ጽሑፍ ይፈልጉ።' : 'Enter a number like #0006 or keywords from the post.'}
          </small>
        </div>
        <label className="field">
          <span>{am ? 'ሁኔታ' : 'Status'}</span>
          <select className="field-input" value={filters.status} onChange={(event) => updateFilter('status', event.target.value)}>
            {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{am ? option.am : option.en}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{am ? 'ምንጭ' : 'Source'}</span>
          <select className="field-input" value={filters.source} onChange={(event) => updateFilter('source', event.target.value)}>
            <option value="all">{am ? 'ሁሉም ምንጮች' : 'All sources'}</option>
            <option value="telegram">{am ? 'ቴሌግራም' : 'Telegram'}</option>
            <option value="web">{am ? 'ድር / አሳሽ' : 'Web / browser'}</option>
          </select>
        </label>
        <label className="field">
          <span>{am ? 'ርዕስ' : 'Topic'}</span>
          <select className="field-input" value={filters.category} onChange={(event) => updateFilter('category', event.target.value)}>
            <option value="all">{am ? 'ሁሉም ርዕሶች' : 'All topics'}</option>
            <option value="none">{am ? 'ርዕስ የሌላቸው' : 'No topic'}</option>
            {categories.map((category) => (
              <option key={category.slug} value={category.slug}>{am ? category.nameAm : category.nameEn}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{am ? 'ወር' : 'Month'}</span>
          <input className="field-input" type="month" value={filters.month} onChange={(event) => updateFilter('month', event.target.value)} />
        </label>
        <label className="field">
          <span>{am ? 'ከቀን' : 'From date'}</span>
          <input className="field-input" type="date" value={filters.from} onChange={(event) => updateFilter('from', event.target.value)} />
        </label>
        <label className="field">
          <span>{am ? 'እስከ ቀን' : 'To date'}</span>
          <input className="field-input" type="date" value={filters.to} onChange={(event) => updateFilter('to', event.target.value)} />
        </label>
      </div>
      <p className="cleanup-date-hint">
        {am ? 'ወር ወይም ቀን ክልል ይምረጡ፤ ሁለቱንም በአንድ ጊዜ መጠቀም አይቻልም።' : 'Choose a month or a date range; they cannot be combined.'}
      </p>

      <div className="cleanup-actions">
        <button type="button" className="pill-btn" disabled={loading || removing} onClick={() => void loadPreview(filters)}>
          {loading ? (am ? 'በመቁጠር ላይ…' : 'Counting…') : (am ? 'ተዛማጅ ኑዛዜዎችን ቅድመ እይታ' : 'Preview matching confessions')}
        </button>
        {preview && <strong className="cleanup-count">{preview.count.toLocaleString()} {am ? 'ኑዛዜዎች ተዛምደዋል' : 'matching confessions'}</strong>}
      </div>

      {error && <p className="cleanup-error" role="alert">{error}</p>}
      {success && <p className="cleanup-success" role="status">{success}</p>}

      {preview && preview.count > 0 && (
        <>
          <ul className="cleanup-preview-list" aria-label={am ? 'የሚወገዱ ኑዛዜዎች' : 'Confessions to remove'}>
            {preview.items.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.confessionNumber ? `#${String(item.confessionNumber).padStart(4, '0')}` : item.id.slice(0, 8)}</strong>
                  <span>{dateLabel(item.createdAt, am)} · {statusLabel(item.status)} · {item.category ? (am ? item.category.nameAm : item.category.nameEn) : (am ? 'ርዕስ የለም' : 'No topic')}</span>
                </div>
                <p>{item.content || (am ? 'የሚዲያ ልጥፍ' : 'Media-only post')}</p>
              </li>
            ))}
            {preview.count > preview.items.length && (
              <li className="cleanup-preview-more">
                {am ? `እና ${preview.count - preview.items.length} ተጨማሪ…` : `and ${preview.count - preview.items.length} more…`}
              </li>
            )}
          </ul>

          <div className="cleanup-confirm">
            <label className="field" htmlFor="cleanup-confirmation">
              <span>
                {am
                  ? `ለማረጋገጥ REMOVE ${preview.count} ብለው ይጻፉ`
                  : <>Type <code>REMOVE {preview.count}</code> to confirm</>}
              </span>
              <input
                id="cleanup-confirmation"
                className="field-input"
                value={confirmation}
                autoComplete="off"
                spellCheck={false}
                placeholder={`REMOVE ${preview.count}`}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="cleanup-remove-btn"
              disabled={removing || loading || confirmation !== `REMOVE ${preview.count}`}
              onClick={() => void removeMatches()}
            >
              {removing
                ? (am ? 'በማስወገድ ላይ…' : 'Removing…')
                : (am ? `${preview.count} ኑዛዜዎችን አስወግድ` : `Remove ${preview.count} confessions`)}
            </button>
          </div>
        </>
      )}

      {preview && preview.count === 0 && (
        <div className="admin-empty" role="status">{am ? 'ከእነዚህ መመዘኛዎች ጋር የሚዛመድ ኑዛዜ የለም።' : 'No confessions match these filters.'}</div>
      )}
    </section>
  );
}
