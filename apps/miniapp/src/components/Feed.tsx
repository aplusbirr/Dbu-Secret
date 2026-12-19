import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchPublishingSettings, loadFeed, loadPostByNumber, readCachedFeed } from '../api';
import { categories, type Confession } from '../data';
import { linkFocus, withLinkedPost, type LinkLookup } from '../linkedPost';
import { ConfessionCard } from './ConfessionCard';
import { CategoryIcon, IconBookmark, IconChevron, IconClose, IconFlame, IconLock, IconRefresh, IconSearch, IconSend, IconShield, IconSparkle } from './Icons';
import { FeedSkeleton } from './Skeletons';
import { mergeHeroConfig, readHeroConfig, subscribeHeroConfig, type HeroConfig } from '../heroConfig';
import { haptic } from '../telegram';
import { readSavedIds } from '../storage';

const JUMP_THRESHOLD = 50;

function totalReactions(c: Confession): number {
  const r = c.reactions;
  return (r?.like ?? 0) + (r?.love ?? 0) + (r?.dislike ?? 0) + (r?.haha ?? 0) + (r?.sad ?? 0) + (r?.cry ?? 0) + (r?.vomit ?? 0);
}

interface Props {
  lang: 'en' | 'am';
  unlimitedReactions?: boolean;
  refreshKey?: number;
  focusNumber?: number | null;
  /** A comment on the focused post to open (from a reply notice's "View reply"). */
  focusCommentId?: string | null;
  onFocusHandled?: () => void;
  onCompose: (initialCategory?: string | null) => void;
  onOpenExplore?: () => void;
  onToast: (message: string) => void;
}

export function Feed({
  lang,
  unlimitedReactions = false,
  refreshKey = 0,
  focusNumber = null,
  focusCommentId = null,
  onFocusHandled,
  onCompose,
  onOpenExplore,
  onToast,
}: Props) {
  const [active, setActive] = useState<string | null>(null);
  const [items, setItems] = useState<Confession[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [source, setSource] = useState<'live' | 'demo' | 'preview' | 'error' | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [atTop, setAtTop] = useState(true);
  const [sort, setSort] = useState<'new' | 'loved' | 'saved'>('new');
  const [savedIds, setSavedIds] = useState<string[]>(() => readSavedIds());
  const [hero, setHero] = useState<HeroConfig>(() => readHeroConfig());
  const [communityStats, setCommunityStats] = useState<{ enabled: boolean; count: number }>({ enabled: false, count: 0 });
  const [animatedMemberCount, setAnimatedMemberCount] = useState(0);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  /* The post and comment a "View reply" link opens; cleared with the post highlight. */
  const [commentFocus, setCommentFocus] = useState<{ confessionId: string; commentId: string } | null>(null);
  /* A linked post looked up by number, shown first while the loaded pages don't hold it. */
  const [linkLookup, setLinkLookup] = useState<LinkLookup | null>(null);
  const focusNumberRef = useRef(focusNumber);
  focusNumberRef.current = focusNumber;
  const shown = useMemo(() => withLinkedPost(items, linkLookup?.post ?? null), [items, linkLookup]);
  const [searchQuery, setSearchQuery] = useState('');
  const [serverSearch, setServerSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastRefreshRef = useRef({ nonce, refreshKey });
  const feedGenerationRef = useRef(0);

  useEffect(() => subscribeHeroConfig(setHero), []);
  useEffect(() => {
    const target = communityStats.count;
    if (!communityStats.enabled || target <= 0) {
      setAnimatedMemberCount(target);
      return;
    }
    const start = animatedMemberCount > 0 ? animatedMemberCount : Math.max(0, target - 12);
    const duration = 700;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setAnimatedMemberCount(Math.round(start + (target - start) * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [communityStats.enabled, communityStats.count]);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void fetchPublishingSettings().then((settings) => {
        if (active) {
          setCommunityStats(settings.communityStats);
          if (settings.homeHero) setHero(mergeHeroConfig(settings.homeHero));
        }
      });
    };
    refresh();
    const interval = window.setInterval(refresh, 15_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => setServerSearch(searchQuery.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);
  useEffect(() => {
    setHero(readHeroConfig());
  }, [refreshKey]);

  useEffect(() => {
    let alive = true;
    const generation = ++feedGenerationRef.current;
    const force = lastRefreshRef.current.nonce !== nonce || lastRefreshRef.current.refreshKey !== refreshKey;
    lastRefreshRef.current = { nonce, refreshKey };
    // A refresh lets go of a linked post once its link has been handled.
    if (force && focusNumberRef.current === null) setLinkLookup(null);
    setPage(1);
    setLoadingMore(false);
    // A feed saved from the last visit shows straight away while the fresh one loads.
    const cached = serverSearch ? null : readCachedFeed(active ?? undefined);
    if (cached) {
      setItems(cached);
      setTotal(cached.length);
      setSource('live');
      setLoading(false);
    } else {
      setLoading(true);
    }
    void loadFeed(active ?? undefined, { force, page: 1, search: serverSearch }).then((result) => {
      if (!alive || generation !== feedGenerationRef.current) return;
      setItems(result.items);
      setTotal(result.total);
      setPage(result.page);
      setSource(result.source);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [active, nonce, refreshKey, serverSearch]);

  const loadMore = async () => {
    if (loadingMore || loading || source !== 'live' || items.length >= total) return;
    const generation = feedGenerationRef.current;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const result = await loadFeed(active ?? undefined, { page: nextPage, search: serverSearch });
      if (generation !== feedGenerationRef.current) return;
      if (result.source !== 'live') {
        setSource(result.source);
        return;
      }
      setItems((current) => {
        const existing = new Set(current.map((item) => item.id));
        return [...current, ...result.items.filter((item) => !existing.has(item.id))];
      });
      setPage(result.page);
      setTotal(result.total);
    } finally {
      if (generation === feedGenerationRef.current) setLoadingMore(false);
    }
  };

  const syncSaved = () => setSavedIds(readSavedIds());
  const trimmedQuery = searchQuery.trim();

  const filtered = useMemo(() => {
    const byCat = active ? shown.filter((c) => slugFor(c.category) === active) : shown;
    const bySaved = sort === 'saved' ? byCat.filter((c) => savedIds.includes(c.id)) : byCat;
    if (!trimmedQuery) return bySaved;
    const terms = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);
    return bySaved.filter((c) => {
      const tagged = `#${c.number}`;
      const haystack = `${c.content} ${c.category} ${c.categoryAm} ${c.number} ${tagged}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [shown, active, sort, savedIds, trimmedQuery]);

  const ordered = useMemo(() => {
    if (sort === 'loved') {
      return [...filtered].sort((a, b) => totalReactions(b) - totalReactions(a));
    }
    return filtered;
  }, [filtered, sort]);

  const totals = useMemo(() => {
    let comments = 0;
    for (const c of filtered) comments += c.comments ?? 0;
    return { comments };
  }, [filtered]);

  const hottest = useMemo(() => {
    let best: { confession: Confession; total: number } | null = null;
    for (const c of items) {
      const total = totalReactions(c);
      if (!best || total > best.total) best = { confession: c, total };
    }
    return best && best.total >= JUMP_THRESHOLD ? best : null;
  }, [items]);

  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>('.screen');
    const read = () => {
      const y = scroller ? scroller.scrollTop : window.scrollY;
      setAtTop(y < 320);
    };
    read();
    const target: EventTarget = scroller ?? window;
    target.addEventListener('scroll', read, { passive: true });
    return () => target.removeEventListener('scroll', read);
  }, [loading]);

  // A linked post is looked up by number too, so a post past the loaded pages still opens.
  useEffect(() => {
    if (focusNumber === null) return;
    let alive = true;
    void loadPostByNumber(focusNumber).then((post) => {
      if (alive) setLinkLookup({ number: focusNumber, post });
    });
    return () => {
      alive = false;
    };
  }, [focusNumber]);

  useEffect(() => {
    if (loading || focusNumber === null) return;
    const focus = linkFocus(shown, focusNumber, linkLookup);
    if (focus.kind === 'wait') return;
    if (focus.kind === 'missing') {
      onToast(lang === 'am' ? 'ይህ ምስጢር ከአሁን በኋላ አይገኝም።' : 'That confession is no longer available.');
      onFocusHandled?.();
      return;
    }
    const match = focus.post;
    if (active !== null) setActive(null);
    if (sort === 'saved') setSort('new');
    if (searchQuery) setSearchQuery('');
    const scrollTimer = window.setTimeout(() => {
      document.getElementById(`confession-${match.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedId(match.id);
      // The card opens its comments at the linked comment.
      if (focusCommentId) setCommentFocus({ confessionId: match.id, commentId: focusCommentId });
    }, 80);
    const clearTimer = window.setTimeout(() => {
      setHighlightedId(null);
      setCommentFocus(null);
      onFocusHandled?.();
    }, 2600);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [loading, focusNumber, focusCommentId, shown, linkLookup, active, sort, searchQuery, onFocusHandled, onToast, lang]);

  useEffect(() => {
    const onSlash = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const el = event.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onSlash);
    return () => window.removeEventListener('keydown', onSlash);
  }, []);

  useEffect(() => {
    let mounted = true;
    const refreshLatest = async () => {
      if (document.visibilityState === 'hidden') return;
      const latest = await loadFeed(active ?? undefined, { force: true, search: serverSearch });
      if (!mounted || latest.source !== 'live') return;
      setItems((current) => {
        const latestIds = new Set(latest.items.map((item) => item.id));
        return [...latest.items, ...current.filter((item) => !latestIds.has(item.id))];
      });
      setTotal(latest.total);
    };
    const timer = window.setInterval(() => void refreshLatest(), 45_000);
    document.addEventListener('visibilitychange', refreshLatest);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshLatest);
    };
  }, [active, serverSearch]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of items) {
      const slug = slugFor(item.category);
      map[slug] = (map[slug] ?? 0) + 1;
    }
    return map;
  }, [items]);

  function jump() {
    haptic('tap');
    if (atTop && hottest) {
      if (active !== null || sort === 'saved') {
        setActive(null);
        setSort('new');
        window.setTimeout(() => {
          document.getElementById(`confession-${hottest.confession.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      } else {
        document.getElementById(`confession-${hottest.confession.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      const scroller = document.querySelector<HTMLElement>('.screen');
      if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  const heroCopy = hero[lang];
  const heroFontFamily =
    hero.fontFamily === 'georgia' ? 'Georgia, serif'
      : hero.fontFamily === 'jakarta' ? '"Plus Jakarta Sans", sans-serif'
        : hero.fontFamily === 'system' ? 'ui-sans-serif, system-ui, sans-serif'
          : 'var(--font-display)';
  const heroTitleSize = hero.fontSize === 'small' ? 'clamp(1.65rem, 3.6vw, 2.35rem)'
    : hero.fontSize === 'medium' ? 'clamp(1.85rem, 4vw, 2.65rem)'
      : 'clamp(2rem, 4.2vw, 3rem)';

  return (
    <div className="feed-layout">
      <div className="feed-primary">
      {hero.visible && (
        <section className="hero">
          <div className="hero-top">
            <span className="hero-crest" aria-hidden="true">
              <img src="/dbu-secret-logo-128.png" alt="" width={40} height={40} referrerPolicy="no-referrer" />
            </span>
            <span className="hero-eyebrow">
              <IconShield width={13} height={13} />
              <span>{heroCopy.eyebrow}</span>
            </span>
          </div>

          <h1 className="hero-title" style={{ fontFamily: heroFontFamily, fontSize: heroTitleSize }}>
            {heroCopy.headline}
            <em>{heroCopy.emphasis}</em>
          </h1>

          <p className="hero-copy">{heroCopy.body}</p>

          <div className="hero-actions">
            <button type="button" className="hero-cta" onClick={() => onCompose(active)}>
              <IconSend width={17} height={17} />
              <span>{heroCopy.cta}</span>
            </button>
            {communityStats.enabled && (
              <div className="hero-member-total" aria-label={lang === 'am' ? 'የቦት ተጠቃሚዎች ጠቅላላ' : 'Total bot users'}>
                <span className="hero-member-total-dot" aria-hidden="true" />
                <strong>{animatedMemberCount.toLocaleString(lang === 'am' ? 'am-ET' : 'en-US')}</strong>
                <span>{lang === 'am' ? 'በማህበረሰባችን ያሉ ተማሪዎች' : 'students in our community'}</span>
              </div>
            )}
            <p className="hero-assure">{heroCopy.assure}</p>
          </div>
        </section>
      )}

      {hero.showPrompts && hero.prompts.length > 0 && (
        <div className="mini-prompts" role="group" aria-label={lang === 'am' ? 'መነሻ ሀሳቦች' : 'Quick prompts'}>
          {hero.prompts.map((p, idx) => (
            <button
              type="button"
              key={`${p.slug}-${idx}`}
              className="mini-prompt-btn"
              onClick={() => onCompose(p.slug)}
            >
              <span>{lang === 'am' ? p.am : p.en}</span>
              <IconChevron width={13} height={13} />
            </button>
          ))}
        </div>
      )}

      <div className="chips" role="tablist" aria-label="Categories">
        <button
          type="button"
          className="chip"
          role="tab"
          aria-selected={active === null}
          data-active={active === null}
          onClick={() => {
            haptic('tap');
            setActive(null);
          }}
        >
          <IconSparkle width={14} height={14} />
          <span>{lang === 'am' ? 'ሁሉም' : 'All'}</span>
        </button>
        {categories.map((c) => (
          <button
            type="button"
            key={c.slug}
            className="chip"
            data-cat={c.slug}
            role="tab"
            aria-selected={active === c.slug}
            data-active={active === c.slug}
            onClick={() => {
              haptic('tap');
              setActive(active === c.slug ? null : c.slug);
            }}
          >
            <CategoryIcon slug={c.slug} width={14} height={14} />
            <span>{lang === 'am' ? c.am : c.en}</span>
          </button>
        ))}
      </div>

      {source === 'demo' && !loading && (
        <div className="state-banner">
          <IconSparkle width={15} height={15} />
          <span>
            {lang === 'am'
              ? 'የናሙና ይዘት — ከቀጥታ አገልግሎቱ ጋር አልተገናኘም።'
              : 'Showing sample confessions while the live service is offline.'}
          </span>
          <button
            type="button"
            className="state-retry"
            onClick={() => {
              haptic('tap');
              setNonce((n) => n + 1);
            }}
          >
            {lang === 'am' ? 'እንደገና' : 'Retry'}
          </button>
        </div>
      )}

      {source === 'error' && !loading && (
        <div className="state-banner" role="status">
          <IconSparkle width={15} height={15} />
          <span>
            {lang === 'am'
              ? items.length > 0
                ? 'ከቀጥታ አገልግሎቱ ጋር መገናኘት አልተቻለም። የተቀመጡ ልጥፎች እየታዩ ነው።'
                : 'ከቀጥታ አገልግሎቱ ጋር መገናኘት አልተቻለም። እባክዎ እንደገና ይሞክሩ።'
              : items.length > 0
                ? 'Could not reach the live service. Showing saved posts.'
                : 'Could not reach the live service. Please try again.'}
          </span>
          <button
            type="button"
            className="state-retry"
            onClick={() => {
              haptic('tap');
              setNonce((n) => n + 1);
            }}
          >
            {lang === 'am' ? 'እንደገና' : 'Retry'}
          </button>
        </div>
      )}

      {source === 'preview' && !loading && (
        <div className="state-banner">
          <IconSparkle width={15} height={15} />
          <span>
            {lang === 'am'
              ? 'የቅድመ-እይታ ሁኔታ — በቴሌግራም ሲከፈት ቀጥታ ወደ ቻናሉ ይገናኛል።'
              : 'Preview mode — posts you write stay on this device.'}
          </span>
        </div>
      )}

      <div className="feed-search-wrap">
        <div className="search-field feed-search-field">
          <IconSearch width={17} height={17} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && searchQuery) {
                event.preventDefault();
                setSearchQuery('');
              }
            }}
            placeholder={
              lang === 'am'
                ? 'በቃል ወይም በቁጥር ፈልግ…'
                : 'Search words or #number…'
            }
            aria-label={lang === 'am' ? 'በዜናው ውስጥ ፈልግ' : 'Search loaded confessions'}
            enterKeyHint="search"
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear feed-search-clear"
              onClick={() => {
                haptic('tap');
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label={lang === 'am' ? 'ፍለጋውን አጽዳ' : 'Clear search'}
            >
              <IconClose width={15} height={15} />
            </button>
          )}
        </div>
      </div>

      <div className="section-head">
        <div className="section-lead">
          <h2 className="section-title">
            {trimmedQuery
              ? lang === 'am'
                ? `«${trimmedQuery}»`
                : `Matches for “${trimmedQuery}”`
              : sort === 'saved'
                ? lang === 'am'
                  ? 'የተቀመጡ'
                  : 'Saved confessions'
                : active
                  ? lang === 'am'
                    ? (categories.find((c) => c.slug === active)?.am ?? 'በዚህ ምድብ')
                    : (categories.find((c) => c.slug === active)?.en ?? 'This category')
                  : lang === 'am'
                    ? 'የቅርብ ጊዜ'
                    : 'Fresh confessions'}
          </h2>
          <span className="section-meta">
            {loading ? (
              <span className="skel skel-inline" aria-hidden="true" />
            ) : lang === 'am' ? (
              `${filtered.length} ልጥፎች · ${totals.comments} አስተያየቶች`
            ) : (
              `${filtered.length} ${filtered.length === 1 ? 'post' : 'posts'} · ${totals.comments} ${totals.comments === 1 ? 'comment' : 'comments'}`
            )}
          </span>
        </div>
        <div className="sort" role="group" aria-label={lang === 'am' ? 'ደረጃ' : 'Sort feed'}>
          <button
            type="button"
            data-active={sort === 'new'}
            aria-pressed={sort === 'new'}
            onClick={() => {
              haptic('tap');
              setSort('new');
            }}
          >
            <IconSparkle width={13} height={13} />
            <span>{lang === 'am' ? 'አዲስ' : 'Newest'}</span>
          </button>
          <button
            type="button"
            data-active={sort === 'loved'}
            aria-pressed={sort === 'loved'}
            onClick={() => {
              haptic('tap');
              setSort('loved');
            }}
          >
            <IconFlame width={13} height={13} />
            <span>{lang === 'am' ? 'ተወዳጅ' : 'Most loved'}</span>
          </button>
          <button
            type="button"
            data-active={sort === 'saved'}
            aria-pressed={sort === 'saved'}
            onClick={() => {
              haptic('tap');
              setSort('saved');
            }}
          >
            <IconBookmark width={13} height={13} />
            <span>
              {lang === 'am' ? 'የተቀመጡ' : 'Saved'}
              {savedIds.length > 0 && ` (${savedIds.length})`}
            </span>
          </button>
        </div>
        <button
          type="button"
          className="feed-refresh"
          data-loading={loading || undefined}
          onClick={() => {
            haptic('tap');
            setNonce((value) => value + 1);
          }}
          disabled={loading}
        >
          <IconRefresh width={14} height={14} />
          <span>{lang === 'am' ? 'አድስ' : 'Refresh'}</span>
        </button>
      </div>

      <div className="feed">
        {loading && (
          <FeedSkeleton
            count={3}
            label={lang === 'am' ? 'ማሳወቂያዎች በመጫን ላይ…' : 'Loading confessions…'}
          />
        )}

        {!loading && ordered.length === 0 && (
          <div className="empty">
            <span className="empty-mark" aria-hidden="true">
              {trimmedQuery ? (
                <IconSearch width={22} height={22} />
              ) : sort === 'saved' ? (
                <IconBookmark width={22} height={22} />
              ) : (
                <IconSparkle width={22} height={22} />
              )}
            </span>
            <p className="empty-title">
              {trimmedQuery
                ? lang === 'am'
                  ? 'የሚዛመድ ምስጢር አልተገኘም።'
                  : 'No matching confessions.'
                : sort === 'saved'
                  ? lang === 'am'
                    ? 'እስካሁን የተቀመጠ ልጥፍ የለም።'
                    : 'No saved confessions yet.'
                  : lang === 'am'
                    ? 'እስካሁን በዚህ ምድብ ምንም የለም።'
                    : 'Nothing here yet.'}
            </p>
            <p className="empty-copy">
              {trimmedQuery
                ? lang === 'am'
                  ? `በተጫኑት ልጥፎች ውስጥ ለ«${trimmedQuery}» ውጤት አልተገኘም።`
                  : `Nothing in the currently loaded posts matched “${trimmedQuery}”.`
                : sort === 'saved'
                  ? lang === 'am'
                    ? 'በማንኛውም ልጥፍ ላይ «አስቀምጥ» የሚለውን ይንኩ።'
                    : 'Tap Save on any confession to keep it in your reading list.'
                  : lang === 'am'
                    ? 'የመጀመሪያው ሁን።'
                    : 'Be the first to say something real.'}
            </p>
            <div className="empty-actions">
              {trimmedQuery ? (
                <button
                  type="button"
                  className="empty-cta"
                  onClick={() => {
                    haptic('tap');
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                >
                  {lang === 'am' ? 'ፍለጋውን አጽዳ' : 'Clear search'}
                </button>
              ) : sort === 'saved' ? (
                <button
                  type="button"
                  className="empty-cta"
                  onClick={() => {
                    haptic('tap');
                    setSort('new');
                  }}
                >
                  {lang === 'am' ? 'ወደ ዜና ተመለስ' : 'Browse fresh feed'}
                </button>
              ) : (
                <button type="button" className="empty-cta" onClick={() => onCompose(active)}>
                  <IconSend width={16} height={16} />
                  <span>{lang === 'am' ? 'ማሳወቂያ ጻፍ' : 'Write a confession'}</span>
                </button>
              )}
              {active && (
                <button
                  type="button"
                  className="empty-clear"
                  onClick={() => {
                    haptic('tap');
                    setActive(null);
                  }}
                >
                  {lang === 'am' ? 'ሁሉንም አሳይ' : 'Show all confessions'}
                </button>
              )}
            </div>
          </div>
        )}

        {!loading &&
          ordered.map((c) => (
            <ConfessionCard
              key={c.id}
              confession={c}
              lang={lang}
              unlimitedReactions={unlimitedReactions}
              onToast={onToast}
              onSavedChange={syncSaved}
              anchorId={`confession-${c.id}`}
              highlighted={highlightedId === c.id}
              highlightQuery={trimmedQuery}
              openCommentId={commentFocus?.confessionId === c.id ? commentFocus.commentId : null}
            />
          ))}

        {!loading && source === 'live' && items.length < total && (
          <button type="button" className="feed-load-more" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore
              ? lang === 'am' ? 'በመጫን ላይ…' : 'Loading…'
              : lang === 'am' ? 'ተጨማሪ ልጥፎችን ጫን' : 'Load more confessions'}
          </button>
        )}

        {!loading && source === 'live' && items.length >= total && ordered.length > 2 && (
          <p className="feed-end">
            <span aria-hidden="true" />
            {lang === 'am' ? 'ሁሉንም አይተዋል' : "You're all caught up"}
            <span aria-hidden="true" />
          </p>
        )}
      </div>
      </div>

      <aside className="feed-rail" aria-label={lang === 'am' ? 'የግቢ መረጃ' : 'Campus boards and rules'}>
        <section className="rail-card">
          <div className="rail-head">
            <h2>{lang === 'am' ? 'ምድቦች' : 'Campus boards'}</h2>
            {onOpenExplore && (
              <button type="button" className="rail-link" onClick={onOpenExplore}>
                {lang === 'am' ? 'ፍለጋ' : 'Search all'}
              </button>
            )}
          </div>
          <div className="rail-boards">
            <button
              type="button"
              className="rail-board-row"
              data-active={active === null}
              onClick={() => {
                haptic('tap');
                setActive(null);
              }}
            >
              <span className="rail-board-label">
                <span className="rail-board-icon"><IconSparkle width={13} height={13} /></span>
                <span>{lang === 'am' ? 'ሁሉም ልጥፎች' : 'All confessions'}</span>
              </span>
              <b>{loading ? '·' : items.length}</b>
            </button>
            {categories.slice(0, 8).map((c) => (
              <button
                type="button"
                key={c.slug}
                className="rail-board-row"
                data-cat={c.slug}
                data-active={active === c.slug}
                onClick={() => {
                  haptic('tap');
                  setActive(active === c.slug ? null : c.slug);
                }}
              >
                <span className="rail-board-label">
                  <span className="rail-board-icon"><CategoryIcon slug={c.slug} width={13} height={13} /></span>
                  <span>{lang === 'am' ? c.am : c.en}</span>
                </span>
                <b>{loading ? '·' : (categoryCounts[c.slug] ?? 0)}</b>
              </button>
            ))}
          </div>
        </section>

        <section className="rail-card">
          <div className="rail-safety-head">
            <IconShield width={16} height={16} />
            <h2>{lang === 'am' ? 'ስም-አልባ መድረክ' : 'Safe & anonymous'}</h2>
          </div>
          <p className="rail-copy">
            {lang === 'am'
              ? 'ስም፣ የዶርም ቁጥር ወይም ማስፈራሪያ አይፈቀድም። ህግ የሚጥስ ምስጢር ሪፖርት ያድርጉ፤ አስተዳዳሪዎች ያስወግዱታል።'
              : 'No names, dorm numbers, or harassment. Report a confession that breaks the rules and admins will take it down.'}
          </p>
          <div className="rail-meta">
            <IconLock width={14} height={14} />
            <span>{lang === 'am' ? 'ማንነትዎ ሚስጥር ነው' : 'Zero identity stored on posts'}</span>
          </div>
          <button type="button" className="rail-compose-btn" onClick={() => onCompose(active)}>
            <IconSend width={15} height={15} />
            <span>{lang === 'am' ? 'ማሳወቂያ ጻፍ' : 'Write anonymously'}</span>
          </button>
        </section>
      </aside>

      {!loading && hottest && (
        <button
          type="button"
          className="jump"
          onClick={jump}
          aria-label={
            atTop
              ? lang === 'am'
                ? `ወደ ትልቁ ማሳወቂያ ውረድ (#${hottest.confession.number})`
                : `Jump to the most-reacted confession (#${hottest.confession.number})`
              : lang === 'am'
                ? 'ወደ ላይ ተመለስ'
                : 'Back to the top'
          }
        >
          <IconChevron width={15} height={15} className={atTop ? 'jump-arrow jump-down' : 'jump-arrow jump-up'} />
          <span>{atTop ? (lang === 'am' ? 'ተወዳጅ' : 'Most loved') : lang === 'am' ? 'ወደ ላይ' : 'Back to top'}</span>
        </button>
      )}
    </div>
  );
}

function slugFor(category: string): string {
  const match = categories.find((c) => c.en === category || c.am === category);
  return match?.slug ?? 'other';
}
