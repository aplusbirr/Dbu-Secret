import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { loadFeed, loadTopics, type FeedPage, type TopicCounts } from '../api';
import { ensureAvatarLook } from '../avatar';
import {
  confessionCount,
  previewResults,
  snippetParts,
  topicColor,
  topicName,
  totalReactions,
  type BrowseSort,
} from '../browse';
import { categories, categoryBySlug, categoryOf, isMature, type Category, type Confession } from '../data';
import { ensureAlias } from '../storage';
import { haptic, useTelegramBack } from '../telegram';
import { ConfessionCard } from './ConfessionCard';
import {
  CategoryIcon,
  IconCamera,
  IconChevron,
  IconClose,
  IconComment,
  IconEye,
  IconEyeOff,
  IconHeart,
  IconPencil,
  IconPlay,
  IconSearch,
  IconShield,
} from './Icons';
import { PrivacySheet } from './PrivacySheet';
import '../browse.css';

type Lang = 'en' | 'am';

interface Props {
  lang: Lang;
  refreshKey?: number;
  onCompose?: (initialCategory?: string | null) => void;
  onToast: (message: string) => void;
}

/** The list on screen: the view it belongs to (topic, search and order) and how far it is loaded. */
interface ListState {
  key: string;
  items: Confession[];
  total: number;
  page: number;
  source: FeedPage['source'];
}

const SEARCH_DELAY_MS = 300;

const viewKeyOf = (topic: string | null, search: string, sort: BrowseSort) =>
  `${topic ?? '*'}|${search.toLowerCase()}|${sort}`;

const isNumberSearch = (search: string) => /^#?\d+$/.test(search);

const COPY_EN = {
  title: 'Browse',
  subtitle: (total: number) => `Search all ${total.toLocaleString('en-US')} confessions, or pick a topic.`,
  subtitleIdle: 'Search every confession, or pick a topic.',
  searchLabel: 'Search confessions',
  placeholder: 'Search words or #number',
  placeholderIn: (name: string) => `Search in ${name}`,
  clear: 'Clear search',
  topics: 'Topics',
  allConfessions: 'All confessions',
  topicList: 'Confessions',
  order: 'Order',
  latest: 'Latest',
  popular: 'Popular',
  results: (count: number) => `${count.toLocaleString('en-US')} ${count === 1 ? 'result' : 'results'}`,
  searching: 'Searching…',
  noMatch: (query: string) => `No confessions match “${query}”`,
  noMatchHint: 'Check the spelling, try fewer words, or search a number like #25.',
  emptyTopic: 'No confessions here yet',
  emptyTopicHint: 'Be the first to share one in this topic.',
  emptyAll: 'No confessions yet',
  emptyAllHint: 'Published confessions will show up here.',
  write: (name: string) => `Write in ${name}`,
  writeShort: 'Write',
  allTopics: 'All topics',
  more: 'Show more',
  loadingMore: 'Loading…',
  end: 'That’s everything.',
  moreFailed: 'Couldn’t load more. Try again.',
  offline: 'Can’t reach the server. Showing confessions saved on this device.',
  preview: 'Preview: sample confessions, not the live channel.',
  errorTitle: 'Couldn’t load confessions',
  errorHint: 'Check your connection and try again.',
  retry: 'Try again',
  rules: 'Community rules',
  rulesSub: 'What’s allowed and how reporting works',
  photo: 'Photo',
  video: 'Video',
  reactions: 'reactions',
  comments: 'comments',
  show18: 'Show 18+ confession',
  hide18: 'Hide 18+ confession',
  matureNote: '18+ confessions stay blurred until you choose to show them.',
  close: 'Close',
  loading: 'Loading confessions…',
  cleared: 'Local data cleared',
};

const COPY_AM: typeof COPY_EN = {
  title: 'ያስሱ',
  subtitle: (total) => `ሁሉንም ${total.toLocaleString('en-US')} ምስጢሮች ይፈልጉ ወይም ምድብ ይምረጡ።`,
  subtitleIdle: 'ሁሉንም ምስጢሮች ይፈልጉ ወይም ምድብ ይምረጡ።',
  searchLabel: 'ምስጢሮችን ፈልግ',
  placeholder: 'በቃል ወይም በ#ቁጥር ፈልግ',
  placeholderIn: () => 'በዚህ ምድብ ውስጥ ፈልግ',
  clear: 'ፍለጋውን አጽዳ',
  topics: 'ምድቦች',
  allConfessions: 'ሁሉም ምስጢሮች',
  topicList: 'ምስጢሮች',
  order: 'ቅደም ተከተል',
  latest: 'አዲስ',
  popular: 'ተወዳጅ',
  results: (count) => `${count.toLocaleString('en-US')} ውጤት`,
  searching: 'በመፈለግ ላይ…',
  noMatch: (query) => `ከ“${query}” ጋር የሚዛመድ ምስጢር የለም`,
  noMatchHint: 'አጻጻፉን ያረጋግጡ፣ ጥቂት ቃላት ይሞክሩ፣ ወይም እንደ #25 ያለ ቁጥር ይፈልጉ።',
  emptyTopic: 'እዚህ እስካሁን ምስጢር የለም',
  emptyTopicHint: 'በዚህ ምድብ የመጀመሪያውን ምስጢር ያጋሩ።',
  emptyAll: 'እስካሁን ምስጢር የለም',
  emptyAllHint: 'የታተሙ ምስጢሮች እዚህ ይታያሉ።',
  write: () => 'በዚህ ምድብ ጻፍ',
  writeShort: 'ጻፍ',
  allTopics: 'ሁሉም ምድቦች',
  more: 'ተጨማሪ አሳይ',
  loadingMore: 'በመጫን ላይ…',
  end: 'ሁሉም ታይተዋል።',
  moreFailed: 'ተጨማሪ መጫን አልተቻለም። እንደገና ይሞክሩ።',
  offline: 'ከአገልጋዩ ጋር መገናኘት አልተቻለም። በዚህ መሣሪያ የተቀመጡ ምስጢሮች እየታዩ ነው።',
  preview: 'ቅድመ-እይታ፦ የናሙና ምስጢሮች እንጂ የቀጥታ ቻናሉ አይደሉም።',
  errorTitle: 'ምስጢሮቹን መጫን አልተቻለም',
  errorHint: 'ግንኙነትዎን ያረጋግጡና እንደገና ይሞክሩ።',
  retry: 'እንደገና ሞክር',
  rules: 'የማህበረሰብ ደንቦች',
  rulesSub: 'ምን እንደሚፈቀድና ሪፖርት እንዴት እንደሚሠራ',
  photo: 'ፎቶ',
  video: 'ቪዲዮ',
  reactions: 'ምላሾች',
  comments: 'አስተያየቶች',
  show18: 'የ18+ ምስጢሩን አሳይ',
  hide18: 'የ18+ ምስጢሩን ደብቅ',
  matureNote: 'የ18+ ምስጢሮች ለማየት እስኪመርጡ ድረስ ደብዝዘው ይቆያሉ።',
  close: 'ዝጋ',
  loading: 'ምስጢሮች በመጫን ላይ…',
  cleared: 'የአካባቢ ውሂብ ጸድቷል',
};

const COPY = { en: COPY_EN, am: COPY_AM };

const accent = (slug: string | null | undefined) => ({ '--cat': topicColor(slug) }) as CSSProperties;

export function Explore({ lang, refreshKey = 0, onCompose, onToast }: Props) {
  const t = COPY[lang];
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState<string | null>(null);
  const [sort, setSort] = useState<BrowseSort>('latest');
  const [list, setList] = useState<ListState | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retry, setRetry] = useState(0);
  /** undefined while loading; null when the counts could not be loaded. */
  const [counts, setCounts] = useState<TopicCounts | null | undefined>(undefined);
  const [openPost, setOpenPost] = useState<Confession | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [rulesOpen, setRulesOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const sheetCloseRef = useRef<HTMLButtonElement>(null);
  /* The last list of every view this visit, so going back to one is instant and keeps its pages. */
  const views = useRef(new Map<string, ListState>());
  const lastLoad = useRef({ refreshKey, retry });
  const mountRefreshKey = useRef(refreshKey);
  const overviewScroll = useRef(0);
  const restoreScroll = useRef<number | null>(null);
  const loadingMoreRef = useRef(false);

  const trimmed = query.trim();
  const mode: 'overview' | 'topic' | 'search' = trimmed ? 'search' : topic ? 'topic' : 'overview';
  const viewKey = viewKeyOf(topic, search, sort);
  const activeTopic = topic ? categoryBySlug(topic) ?? null : null;
  const settled = list !== null && list.key === viewKey && trimmed === search;
  const busy = list !== null && !settled;

  const scroller = () => rootRef.current?.closest<HTMLElement>('.screen') ?? null;

  // Searching waits for a pause in typing; clearing the field is immediate.
  useEffect(() => {
    if (trimmed === search) return;
    if (!trimmed) {
      setSearch('');
      return;
    }
    const timer = window.setTimeout(() => setSearch(trimmed), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [trimmed, search]);

  useEffect(() => {
    let alive = true;
    void loadTopics({ force: refreshKey !== mountRefreshKey.current || retry > 0 }).then((value) => {
      if (alive) setCounts(value);
    });
    return () => {
      alive = false;
    };
  }, [refreshKey, retry]);

  useEffect(() => {
    let alive = true;
    const force = lastLoad.current.refreshKey !== refreshKey || lastLoad.current.retry !== retry;
    lastLoad.current = { refreshKey, retry };
    if (force) views.current.clear();
    const key = viewKeyOf(topic, search, sort);
    const cached = views.current.get(key);
    if (cached) {
      setList(cached);
      return;
    }
    void loadFeed(topic ?? undefined, { search, sort, page: 1, force }).then((page) => {
      const next: ListState = { key, items: page.items, total: page.total, page: page.page, source: page.source };
      // A failed load is not kept, so coming back to this view tries again.
      if (page.source !== 'error') views.current.set(key, next);
      if (alive) setList(next);
    });
    return () => {
      alive = false;
    };
  }, [topic, search, sort, refreshKey, retry]);

  // Back from a topic: the overview returns where the reader left it.
  useLayoutEffect(() => {
    if (topic !== null || restoreScroll.current === null) return;
    scroller()?.scrollTo({ top: restoreScroll.current });
    restoreScroll.current = null;
  }, [topic]);

  const visible = useMemo(() => {
    if (!list) return [];
    return list.source === 'preview' ? previewResults(list.items, { topic, query: search, sort }) : list.items;
  }, [list, topic, search, sort]);

  const live = list?.source === 'live';
  const total = list && live ? list.total : visible.length;
  const hasMore = Boolean(list && live && settled && list.items.length < list.total);

  const loadMore = async () => {
    const current = list;
    if (!current || loadingMoreRef.current || current.key !== viewKey || current.source !== 'live') return;
    if (current.items.length >= current.total) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await loadFeed(topic ?? undefined, { search, sort, page: current.page + 1 });
      if (page.source !== 'live') {
        onToast(t.moreFailed);
        return;
      }
      const seen = new Set(current.items.map((item) => item.id));
      const items = [...current.items, ...page.items.filter((item) => !seen.has(item.id))];
      // An empty page means the list shrank since the first page: stop asking for more.
      const next: ListState = { ...current, items, page: page.page, total: page.items.length > 0 ? page.total : items.length };
      views.current.set(current.key, next);
      setList((shown) => (shown?.key === current.key ? next : shown));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;

  // The next page loads by itself as the reader nears the end of the list.
  useEffect(() => {
    const button = moreRef.current;
    if (!hasMore || !button || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMoreRef.current();
      },
      { root: rootRef.current?.closest('.screen') ?? null, rootMargin: '0px 0px 480px 0px' },
    );
    observer.observe(button);
    return () => observer.disconnect();
  }, [hasMore, list?.key, list?.items.length]);

  const openTopic = (slug: string) => {
    haptic('tap');
    overviewScroll.current = scroller()?.scrollTop ?? 0;
    setTopic(slug);
    setQuery('');
    setSearch('');
    setList(views.current.get(viewKeyOf(slug, '', sort)) ?? null);
    scroller()?.scrollTo({ top: 0 });
  };

  const closeTopic = () => {
    haptic('tap');
    setTopic(null);
    setQuery('');
    setSearch('');
    setList(views.current.get(viewKeyOf(null, '', sort)) ?? null);
    restoreScroll.current = overviewScroll.current;
  };

  const clearSearch = (focus: boolean) => {
    haptic('tap');
    setQuery('');
    setSearch('');
    const cached = views.current.get(viewKeyOf(topic, '', sort));
    if (cached) setList(cached);
    if (focus) inputRef.current?.focus();
  };

  const changeSort = (next: BrowseSort) => {
    if (next === sort) return;
    haptic('tap');
    setSort(next);
    const cached = views.current.get(viewKeyOf(topic, search, next));
    if (cached) setList(cached);
  };

  const retryNow = () => {
    haptic('tap');
    setList(null);
    setRetry((value) => value + 1);
  };

  useTelegramBack(Boolean(openPost), () => setOpenPost(null));
  useTelegramBack(mode !== 'overview', () => {
    if (query) clearSearch(false);
    else closeTopic();
  });

  // The open confession: Escape closes it, focus moves in and returns to the row afterwards.
  useEffect(() => {
    if (!openPost) return;
    const previous = document.activeElement as HTMLElement | null;
    sheetCloseRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenPost(null);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, [openPost]);

  // "/" jumps to the search field on a keyboard.
  useEffect(() => {
    const onSlash = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || openPost || rulesOpen) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onSlash);
    return () => window.removeEventListener('keydown', onSlash);
  }, [openPost, rulesOpen]);

  const topicLabel = activeTopic ? topicName(activeTopic, lang) : '';
  const listTitle = mode === 'search'
    ? settled ? t.results(total) : t.searching
    : mode === 'topic' ? t.topicList : t.allConfessions;

  let body: ReactNode;
  if (!list || (busy && visible.length === 0)) {
    body = <RowsSkeleton label={t.loading} />;
  } else if (list.source === 'error' && visible.length === 0) {
    body = (
      <EmptyState
        icon={<IconSearch width={22} height={22} />}
        title={t.errorTitle}
        hint={t.errorHint}
        action={{ label: t.retry, onClick: retryNow }}
      />
    );
  } else if (visible.length === 0) {
    body = mode === 'search' ? (
      <EmptyState
        icon={<IconSearch width={22} height={22} />}
        title={t.noMatch(trimmed)}
        hint={t.noMatchHint}
        action={{ label: t.clear, onClick: () => clearSearch(true) }}
      />
    ) : activeTopic ? (
      <EmptyState
        icon={<CategoryIcon slug={activeTopic.slug} width={26} height={26} />}
        title={t.emptyTopic}
        hint={t.emptyTopicHint}
        action={onCompose ? { label: t.write(topicLabel), onClick: () => onCompose(activeTopic.slug) } : undefined}
      />
    ) : (
      <EmptyState icon={<IconSearch width={22} height={22} />} title={t.emptyAll} hint={t.emptyAllHint} />
    );
  } else {
    body = (
      <ul className="bx-list" aria-busy={busy}>
        {visible.map((post) => (
          <BrowseRow
            key={post.id}
            post={post}
            lang={lang}
            query={search}
            revealed={Boolean(revealed[post.id])}
            onToggle={() => {
              haptic('tap');
              setRevealed((current) => ({ ...current, [post.id]: !current[post.id] }));
            }}
            onOpen={() => {
              haptic('tap');
              setOpenPost(post);
            }}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="bx" ref={rootRef}>
      {activeTopic ? (
        <section className="bx-hero" style={accent(activeTopic.slug)} aria-labelledby="bx-hero-title">
          <button type="button" className="bx-back" onClick={closeTopic}>
            <IconChevron width={16} height={16} />
            {t.allTopics}
          </button>
          <div className="bx-hero-main">
            <span className="bx-hero-emoji" aria-hidden="true">
              <CategoryIcon slug={activeTopic.slug} width={28} height={28} />
            </span>
            <div className="bx-hero-text">
              <h1 className="bx-hero-title" id="bx-hero-title">{topicLabel}</h1>
              {(counts || activeTopic.mature) && (
                <p className="bx-hero-count">
                  {activeTopic.mature && <span className="bx-badge-18">18+</span>}
                  {counts && confessionCount(counts.counts[activeTopic.slug] ?? 0, lang)}
                </p>
              )}
            </div>
            {onCompose && (
              <button
                type="button"
                className="bx-write"
                aria-label={t.write(topicLabel)}
                onClick={() => onCompose(activeTopic.slug)}
              >
                <IconPencil width={15} height={15} />
                {t.writeShort}
              </button>
            )}
          </div>
          {activeTopic.mature && <p className="bx-hero-note">{t.matureNote}</p>}
        </section>
      ) : (
        <header className="bx-head">
          <h1 className="bx-title">{t.title}</h1>
          <p className="bx-sub">{counts ? t.subtitle(counts.total) : t.subtitleIdle}</p>
        </header>
      )}

      <div className="bx-search" role="search">
        <IconSearch width={18} height={18} />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.preventDefault();
              clearSearch(true);
            }
          }}
          placeholder={activeTopic ? t.placeholderIn(topicLabel) : t.placeholder}
          aria-label={t.searchLabel}
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
        />
        {query && (
          <button type="button" className="bx-search-clear" onClick={() => clearSearch(true)} aria-label={t.clear}>
            <IconClose width={16} height={16} />
          </button>
        )}
      </div>

      {mode === 'overview' && (
        <section className="bx-section" aria-labelledby="bx-topics-title">
          <div className="bx-section-head">
            <h2 className="bx-section-title" id="bx-topics-title">{t.topics}</h2>
          </div>
          <div className="bx-topics">
            {categories.map((category) => (
              <TopicTile
                key={category.slug}
                category={category}
                lang={lang}
                count={counts === undefined ? undefined : counts ? counts.counts[category.slug] ?? 0 : null}
                onOpen={() => openTopic(category.slug)}
              />
            ))}
          </div>
        </section>
      )}

      <section className="bx-section" aria-labelledby="bx-list-title">
        <div className="bx-section-head">
          <h2 className="bx-section-title" id="bx-list-title" aria-live="polite">{listTitle}</h2>
          <div className="bx-seg" role="group" aria-label={t.order}>
            <button type="button" aria-pressed={sort === 'latest'} onClick={() => changeSort('latest')}>
              {t.latest}
            </button>
            <button type="button" aria-pressed={sort === 'top'} onClick={() => changeSort('top')}>
              {t.popular}
            </button>
          </div>
        </div>

        {list?.source === 'preview' && <p className="bx-notice">{t.preview}</p>}
        {list?.source === 'error' && visible.length > 0 && (
          <p className="bx-notice">
            <span>{t.offline}</span>
            <button type="button" onClick={retryNow}>{t.retry}</button>
          </p>
        )}

        {body}

        {hasMore && (
          <button
            ref={moreRef}
            type="button"
            className="bx-more"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore && <span className="bx-spinner" aria-hidden="true" />}
            {loadingMore ? t.loadingMore : t.more}
          </button>
        )}
        {!hasMore && live && settled && visible.length > 10 && <p className="bx-end">{t.end}</p>}
      </section>

      <button type="button" className="bx-rules" onClick={() => { haptic('tap'); setRulesOpen(true); }}>
        <span className="bx-rules-icon" aria-hidden="true"><IconShield width={19} height={19} /></span>
        <span className="bx-rules-text">
          <strong>{t.rules}</strong>
          <span>{t.rulesSub}</span>
        </span>
        <IconChevron width={16} height={16} />
      </button>

      {openPost && (
        <div
          className="sheet-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`#${String(openPost.number).padStart(4, '0')}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpenPost(null);
          }}
        >
          <div className="sheet search-open-sheet">
            <div className="search-open-head">
              <button
                ref={sheetCloseRef}
                type="button"
                className="icon-btn"
                onClick={() => setOpenPost(null)}
                aria-label={t.close}
              >
                <IconClose width={18} height={18} />
              </button>
              <span className="sheet-title">#{String(openPost.number).padStart(4, '0')}</span>
            </div>
            <div className="sheet-body search-open-body">
              <ConfessionCard
                confession={openPost}
                lang={lang}
                onToast={onToast}
                highlightQuery={search && !isNumberSearch(search) ? search : undefined}
                defaultRevealed={Boolean(revealed[openPost.id])}
              />
            </div>
          </div>
        </div>
      )}

      {rulesOpen && (
        <PrivacySheet
          lang={lang}
          initialTab="rules"
          onClose={() => setRulesOpen(false)}
          onCleared={() => {
            // The same reset Profile does, so the new name and avatar show everywhere.
            ensureAvatarLook(ensureAlias());
            setRulesOpen(false);
            onToast(t.cleared);
          }}
        />
      )}
    </div>
  );
}

function TopicTile({ category, lang, count, onOpen }: {
  category: Category;
  lang: Lang;
  /** undefined while loading, null when unknown. */
  count: number | null | undefined;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="bx-topic" style={accent(category.slug)} onClick={onOpen}>
      <span className="bx-topic-emoji" aria-hidden="true">
        <CategoryIcon slug={category.slug} width={20} height={20} />
      </span>
      <span className="bx-topic-text">
        <span className="bx-topic-name">{topicName(category, lang)}</span>
        {count === undefined ? (
          <span className="skel bx-skel-count" aria-hidden="true" />
        ) : count !== null && (
          <span className="bx-topic-count">{confessionCount(count, lang)}</span>
        )}
      </span>
      {category.mature && <span className="bx-badge-18">18+</span>}
    </button>
  );
}

function BrowseRow({ post, lang, query, revealed, onToggle, onOpen }: {
  post: Confession;
  lang: Lang;
  query: string;
  revealed: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const t = COPY[lang];
  const category = categoryOf(post);
  const mature = isMature(post);
  const hidden = mature && !revealed;
  const parts = snippetParts(post.content, query);
  const isVideo = post.media?.type === 'video';

  return (
    <li className="bx-row" data-mature={mature || undefined} style={accent(category?.slug)}>
      <button type="button" className="bx-row-open" onClick={onOpen}>
        <span className="bx-row-meta">
          <span className="bx-row-cat">
            <CategoryIcon slug={category?.slug ?? 'other'} width={13} height={13} />
            <span className="bx-row-cat-name">
              {category ? topicName(category, lang) : lang === 'am' ? post.categoryAm : post.category}
            </span>
          </span>
          <span className="bx-row-num">#{String(post.number).padStart(4, '0')}</span>
          <span className="bx-row-dot" aria-hidden="true">·</span>
          <span>{post.createdAt}</span>
        </span>

        <span className="bx-row-body">
          <span className="bx-row-text" data-hidden={hidden || undefined} aria-hidden={hidden || undefined}>
            {parts.length > 0 ? (
              parts.map((part, index) => (part.match
                ? <mark key={index}>{part.text}</mark>
                : <Fragment key={index}>{part.text}</Fragment>))
            ) : (
              <span className="bx-row-media-label">
                {isVideo ? <IconPlay width={15} height={15} /> : <IconCamera width={15} height={15} />}
                {isVideo ? t.video : t.photo}
              </span>
            )}
          </span>
          {post.media && <Thumb media={post.media} hidden={hidden} />}
        </span>

        <span className="bx-row-foot">
          <span className="bx-metric">
            <IconHeart width={15} height={15} />
            <span className="sr-only">{t.reactions}</span>
            {totalReactions(post)}
          </span>
          <span className="bx-metric">
            <IconComment width={15} height={15} />
            <span className="sr-only">{t.comments}</span>
            {post.comments}
          </span>
          <IconChevron className="bx-row-chev" width={16} height={16} />
        </span>
      </button>

      {mature && (
        <button
          type="button"
          className="bx-reveal"
          aria-pressed={!hidden}
          aria-label={hidden ? t.show18 : t.hide18}
          onClick={onToggle}
        >
          {hidden ? <IconEye width={14} height={14} /> : <IconEyeOff width={14} height={14} />}
          <span aria-hidden="true">18+</span>
        </button>
      )}
    </li>
  );
}

/** A small picture of the attachment: the photo itself, or a video's first frame. */
function Thumb({ media, hidden }: { media: NonNullable<Confession['media']>; hidden: boolean }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const isVideo = media.type === 'video';
  return (
    <span className="bx-thumb" data-state={state} data-hidden={hidden || undefined} aria-hidden="true">
      {/* A photo fades in over this icon; if it cannot load, the icon stays. */}
      {!isVideo && <IconCamera className="bx-thumb-icon" width={20} height={20} />}
      {state !== 'failed' && (isVideo ? (
        <video
          src={`${media.url}#t=0.001`}
          preload="metadata"
          muted
          playsInline
          tabIndex={-1}
          onLoadedData={() => setState('ready')}
          onError={() => setState('failed')}
        />
      ) : (
        <img
          src={media.url}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setState('ready')}
          onError={() => setState('failed')}
        />
      ))}
      {isVideo && <span className="bx-thumb-play"><IconPlay width={14} height={14} /></span>}
    </span>
  );
}

function RowsSkeleton({ label }: { label: string }) {
  return (
    <div className="bx-list" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {[82, 64, 90, 70].map((width, index) => (
        <div className="bx-skel-row" key={index} aria-hidden="true">
          <span className="skel bx-skel-meta" />
          <span className="skel" style={{ width: `${width}%` }} />
          <span className="skel" style={{ width: `${width - 22}%` }} />
          <span className="skel bx-skel-foot" />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ icon, title, hint, action }: {
  icon: ReactNode;
  title: string;
  hint: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="bx-empty" role="status">
      <span className="bx-empty-icon" aria-hidden="true">{icon}</span>
      <strong>{title}</strong>
      <p>{hint}</p>
      {action && (
        <button type="button" className="bx-empty-action" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
