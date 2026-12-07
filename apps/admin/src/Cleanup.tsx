import { useCallback, useEffect, useState } from 'react';
import { TrashIcon } from './icons';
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

export interface CleanupItem {
  id: string;
  confessionNumber: number | null;
  status: string;
  content: string;
  createdAt: string;
  category: { nameEn: string; nameAm: string } | null;
}

export interface CleanupCategory {
  slug: string;
  nameEn: string;
  nameAm: string;
}

export interface CleanupPreview {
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

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function sameFilters(a: CleanupFilters, b: CleanupFilters): boolean {
  return (
    a.status === b.status
    && a.source === b.source
    && a.category === b.category
    && a.search === b.search
    && a.month === b.month
    && a.from === b.from
    && a.to === b.to
  );
}

export function CleanupSection({
  token,
  lang,
  onUnauthorized,
  initialPreview = null,
}: {
  token: string;
  lang: Lang;
  onUnauthorized: () => void;
  initialPreview?: CleanupPreview | null;
}) {
  const am = lang === 'am';
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [preview, setPreview] = useState<CleanupPreview | null>(initialPreview);
  const [categories, setCategories] = useState<CleanupCategory[]>(initialPreview?.categories ?? []);
  const [loading, setLoading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [bulkConfirmed, setBulkConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadPreview = useCallback(async (nextFilters: CleanupFilters, keepMessage = false) => {
    setLoading(true);
    setError(null);
    if (!keepMessage) setSuccess(null);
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
      setBulkConfirmed(false);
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
    }, 260);
    return () => window.clearTimeout(timer);
  }, [filters, loadPreview]);

  const applyFilters = (updater: (current: CleanupFilters) => CleanupFilters) => {
    setFilters(updater);
    setPreview(null);
    setBulkConfirmed(false);
    setError(null);
    setSuccess(null);
  };

  const updateFilter = (key: keyof CleanupFilters, value: string) => {
    applyFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'month' && value) {
        next.from = '';
        next.to = '';
      } else if ((key === 'from' || key === 'to') && value) {
        next.month = '';
      }
      return next;
    });
  };

  const today = isoDateDaysAgo(0);
  const weekAgo = isoDateDaysAgo(6);
  const thisMonth = today.slice(0, 7);
  const isToday = filters.from === today && filters.to === today && !filters.month;
  const isWeek = filters.from === weekAgo && filters.to === today && !filters.month;
  const isMonth = filters.month === thisMonth && !filters.from && !filters.to;
  const hasCustomFilters = !sameFilters(filters, INITIAL_FILTERS);

  const deleteSingleItem = async (item: CleanupItem) => {
    if (deletingId || removing) return;
    setDeletingId(item.id);
    setError(null);
    setSuccess(null);
    const label = item.confessionNumber ? `#${item.confessionNumber}` : item.id.slice(0, 8);
    try {
      const response = await fetch(`${API}/staff/confessions/${encodeURIComponent(item.id)}/remove`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json().catch(() => null);
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok || !body) throw new Error(body?.error?.message ?? `Delete failed (${response.status})`);
      setBulkConfirmed(false);
      let remainingVisible = 0;
      let nextTotal = 0;
      setPreview((current) => {
        if (!current) return current;
        const nextItems = current.items.filter((candidate) => candidate.id !== item.id);
        remainingVisible = nextItems.length;
        nextTotal = Math.max(0, current.count - 1);
        return { ...current, count: nextTotal, items: nextItems };
      });
      const doneMessage = am ? `${label} ከህዝብ እይታ ተወግዷል።` : `Deleted ${label}.`;
      setSuccess(doneMessage);
      if (remainingVisible === 0 && nextTotal > 0) {
        await loadPreview(filters, true);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not delete ${label}.`);
    } finally {
      setDeletingId(null);
    }
  };

  const removeMatches = async () => {
    if (!preview || preview.count < 1 || !bulkConfirmed) return;
    setRemoving(true);
    setError(null);
    setSuccess(null);
    const confirmation = `REMOVE ${preview.count}`;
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
      await loadPreview(filters, true);
      setSuccess(am ? `${body.removed} ምስጢሮች ከህዝብ እይታ ተወግደዋል።` : `${body.removed} posts deleted from public view.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete matching posts.');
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
          <h2>{am ? 'ፈጣን ማጽጃ እና ማጥፊያ' : 'Bulk cleanup'}</h2>
          <span>
            {am
              ? 'ልጥፎችን በቀን፣ በሁኔታ ወይም በቁጥር ያግኙ፤ ከዚያ እያንዳንዱን በአንድ ንኪት ወይም ሁሉንም በአንድ ጊዜ ያጥፉ።'
              : 'Find posts by date, status, topic, or number — delete them one by one or all at once.'}
          </span>
        </div>
      </div>

      <div className="cleanup-warning" role="note">
        <strong>{am ? 'ማስታወሻ' : 'Safe remove'}</strong>
        <span>
          {am
            ? 'የጠፉ ልጥፎች ከህዝብ እይታ ይደበቃሉ፣ ክፍት ሪፖርቶችም ይዘጋሉ፤ የኦዲት መዝገቡ ግን ይቀመጣል።'
            : 'Deleted posts leave public feeds and resolve open reports, while audit history stays saved.'}
        </span>
      </div>

      <div className="cleanup-step">
        <div className="cleanup-step-head">
          <span className="cleanup-step-badge">{am ? 'ደረጃ 1' : 'Step 1'}</span>
          <strong>{am ? 'የሚታዩትን ልጥፎች ይምረጡ' : 'Filter posts'}</strong>
          {hasCustomFilters && (
            <button
              type="button"
              className="cleanup-reset-btn"
              onClick={() => applyFilters(() => INITIAL_FILTERS)}
            >
              {am ? 'ማጣሪያዎችን አጽዳ' : 'Reset filters'}
            </button>
          )}
        </div>

        <div className="cleanup-presets" role="group" aria-label={am ? 'ፈጣን ማጣሪያዎች' : 'Quick filters'}>
          <button
            type="button"
            className="cleanup-preset-chip"
            aria-pressed={isToday}
            onClick={() => applyFilters((current) => ({ ...current, month: '', from: isToday ? '' : today, to: isToday ? '' : today }))}
          >
            {am ? 'ዛሬ' : 'Today'}
          </button>
          <button
            type="button"
            className="cleanup-preset-chip"
            aria-pressed={isWeek}
            onClick={() => applyFilters((current) => ({ ...current, month: '', from: isWeek ? '' : weekAgo, to: isWeek ? '' : today }))}
          >
            {am ? 'ባለፉት 7 ቀናት' : 'Last 7 days'}
          </button>
          <button
            type="button"
            className="cleanup-preset-chip"
            aria-pressed={isMonth}
            onClick={() => applyFilters((current) => ({ ...current, from: '', to: '', month: isMonth ? '' : thisMonth }))}
          >
            {am ? 'በዚህ ወር' : 'This month'}
          </button>
          <button
            type="button"
            className="cleanup-preset-chip"
            aria-pressed={filters.status === 'published'}
            onClick={() => updateFilter('status', 'published')}
          >
            {am ? 'የታተሙ' : 'Published'}
          </button>
          <button
            type="button"
            className="cleanup-preset-chip"
            aria-pressed={filters.status === 'pending'}
            onClick={() => updateFilter('status', 'pending')}
          >
            {am ? 'በመጠበቅ ላይ' : 'Pending'}
          </button>
          <button
            type="button"
            className="cleanup-preset-chip"
            aria-pressed={filters.status === 'rejected'}
            onClick={() => updateFilter('status', 'rejected')}
          >
            {am ? 'ውድቅ የተደረጉ' : 'Rejected'}
          </button>
        </div>

        <div className="cleanup-filters">
          <div className="field cleanup-search-field">
            <span>{am ? 'ምስጢር ፈልግ' : 'Search posts'}</span>
            <AdminSearchField
              value={filters.search}
              maxLength={100}
              placeholder={am ? '#6 ወይም ከጽሑፉ ቃላት' : '#6 or words from the post'}
              clearLabel={am ? 'ፍለጋውን አጽዳ' : 'Clear search'}
              onChange={(next) => updateFilter('search', next)}
            />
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
      </div>

      <div className="cleanup-actions">
        <div className="cleanup-step-head">
          <span className="cleanup-step-badge">{am ? 'ደረጃ 2' : 'Step 2'}</span>
          <strong className="cleanup-count">
            {loading && !preview
              ? (am ? 'በመፈለግ ላይ…' : 'Finding posts…')
              : preview
                ? (am ? `${preview.count.toLocaleString()} የተዛመዱ ልጥፎች` : `${preview.count.toLocaleString()} matching ${preview.count === 1 ? 'post' : 'posts'}`)
                : (am ? 'ውጤት' : 'Results')}
          </strong>
        </div>
        <button type="button" className="pill-btn" disabled={loading || removing} onClick={() => void loadPreview(filters)}>
          {loading ? (am ? 'በመቁጠር ላይ…' : 'Counting…') : (am ? 'አድስ' : 'Refresh')}
        </button>
      </div>

      {error && <p className="cleanup-error" role="alert">{error}</p>}
      {success && <p className="cleanup-success" role="status">{success}</p>}

      {preview && preview.count > 0 && (
        <>
          <div className="cleanup-confirm">
            <label className="cleanup-confirm-check" htmlFor="cleanup-confirm-check">
              <input
                id="cleanup-confirm-check"
                type="checkbox"
                checked={bulkConfirmed}
                onChange={(event) => setBulkConfirmed(event.target.checked)}
              />
              <span>
                {am
                  ? `ሁሉንም ${preview.count.toLocaleString()} የተዛመዱ ልጥፎች ከህዝብ እይታ ለማጥፋት እስማማለሁ`
                  : `Yes, delete all ${preview.count.toLocaleString()} matching posts from public view`}
              </span>
            </label>
            <button
              type="button"
              className="cleanup-remove-btn"
              disabled={removing || loading || deletingId !== null || !bulkConfirmed}
              onClick={() => void removeMatches()}
            >
              <TrashIcon size={15} />
              <span>
                {removing
                  ? (am ? 'በማጥፋት ላይ…' : 'Deleting all…')
                  : (am ? `ሁሉንም ${preview.count.toLocaleString()} አጥፋ` : `Delete all ${preview.count.toLocaleString()}`)}
              </span>
            </button>
          </div>

          <ul className="cleanup-preview-list" aria-label={am ? 'የተዛመዱ ልጥፎች' : 'Matching posts'}>
            {preview.items.map((item) => {
              const busy = deletingId === item.id;
              return (
                <li key={item.id} className="cleanup-item">
                  <div className="cleanup-item-head">
                    <div className="cleanup-item-meta">
                      <strong>{item.confessionNumber ? `#${item.confessionNumber}` : item.id.slice(0, 8)}</strong>
                      <span className="cleanup-item-status">{statusLabel(item.status)}</span>
                      <span>{dateLabel(item.createdAt, am)}</span>
                      <span>· {item.category ? (am ? item.category.nameAm : item.category.nameEn) : (am ? 'ርዕስ የለም' : 'No topic')}</span>
                    </div>
                    <button
                      type="button"
                      className="cleanup-item-delete"
                      disabled={busy || removing || loading}
                      onClick={() => void deleteSingleItem(item)}
                      aria-label={am ? `${item.confessionNumber ? `#${item.confessionNumber}` : ''} አጥፋ` : `Delete ${item.confessionNumber ? `#${item.confessionNumber}` : 'post'}`}
                    >
                      <TrashIcon size={14} />
                      <span>{busy ? (am ? 'በማጥፋት ላይ…' : 'Deleting…') : (am ? 'አጥፋ' : 'Delete')}</span>
                    </button>
                  </div>
                  <p>{item.content || (am ? 'የሚዲያ ልጥፍ' : 'Media-only post')}</p>
                </li>
              );
            })}
            {preview.count > preview.items.length && (
              <li className="cleanup-preview-more">
                {am
                  ? `ከ${preview.count.toLocaleString()} ውስጥ የመጀመሪያዎቹ ${preview.items.length} እየታዩ ነው — ሁሉንም ለማጥፋት ከላይ ያለውን "ሁሉንም አጥፋ" ይጠቀሙ።`
                  : `Showing the latest ${preview.items.length} of ${preview.count.toLocaleString()} matching posts — use "Delete all ${preview.count.toLocaleString()}" above to remove every match.`}
              </li>
            )}
          </ul>
        </>
      )}

      {preview && preview.count === 0 && (
        <div className="admin-empty" role="status">{am ? 'ከእነዚህ መመዘኛዎች ጋር የሚዛመድ ምስጢር የለም።' : 'No posts match these filters.'}</div>
      )}
    </section>
  );
}
