import { useEffect, useMemo, useRef, useState } from 'react';
import { loadFeed } from '../api';
import { categories, isMature, type Confession } from '../data';
import { confessionAuthorPersona, personaForSeed } from '../avatar';
import { ConfessionCard } from './ConfessionCard';
import { IconChevron, IconClose, IconComment, IconEye, IconEyeOff, IconHeart, IconSearch, IconSend, IconShield, IconSparkle, IconTrend } from './Icons';
import { ExploreSkeleton } from './Skeletons';
import { UserAvatar } from './UserAvatar';
import { haptic, useTelegramBack } from '../telegram';

interface Props {
  lang: 'en' | 'am';
  refreshKey?: number;
  onCompose?: (initialCategory?: string | null) => void;
  onToast: (message: string) => void;
}

type Sort = 'latest' | 'top';

const totalReactions = (c: Confession) =>
  c.reactions.like + c.reactions.dislike + c.reactions.haha + c.reactions.sad + c.reactions.cry;

const TRENDING = ['exam', 'dorm', 'friend', 'love', 'internship'];

/** Splits text around the first case-insensitive match so it can be highlighted. */
function snippet(text: string, query: string, width = 128): { before: string; match: string; after: string } {
  if (!query) {
    const trimmed = text.length > width ? `${text.slice(0, width)}…` : text;
    return { before: trimmed, match: '', after: '' };
  }
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index === -1) {
    const trimmed = text.length > width ? `${text.slice(0, width)}…` : text;
    return { before: trimmed, match: '', after: '' };
  }
  const start = Math.max(0, index - 32);
  const before = `${start > 0 ? '…' : ''}${text.slice(start, index)}`;
  const match = text.slice(index, index + query.length);
  const afterEnd = Math.min(text.length, index + query.length + 72);
  const after = `${text.slice(index + query.length, afterEnd)}${afterEnd < text.length ? '…' : ''}`;
  return { before, match, after };
}

export function Explore({ lang, refreshKey = 0, onCompose, onToast }: Props) {
  const [open, setOpen] = useState<string | null>('names');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('latest');
  const [cat, setCat] = useState<string | null>(null);
  const [openPost, setOpenPost] = useState<Confession | null>(null);
  const [revealedMature, setRevealedMature] = useState<Record<string, boolean>>({});
  const [allPosts, setAllPosts] = useState<Confession[]>([]);
  const [loading, setLoading] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const started = performance.now();
    setLoading(true);
    void loadFeed().then((page) => {
      const elapsed = performance.now() - started;
      const wait = Math.max(0, 260 - elapsed);
      const commit = () => {
        if (!alive) return;
        setAllPosts(page.items);
        setLoading(false);
      };
      if (wait > 16) timer = window.setTimeout(commit, wait);
      else commit();
    });
    return () => {
      alive = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [refreshKey]);

  useEffect(() => {
    if (!openPost) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPost(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openPost]);

  useTelegramBack(Boolean(openPost), () => setOpenPost(null));

  useEffect(() => {
    const onSlash = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || openPost) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onSlash);
    return () => window.removeEventListener('keydown', onSlash);
  }, [openPost]);

  const copy = lang === 'am'
    ? {
        title: 'ምድቦች',
        searchLabel: 'ማሳወቂያዎችን ፈልግ',
        placeholder: 'በቃል፣ በምድብ ወይም በቁጥር ፈልግ…',
        clear: 'አጽዳ',
        latest: 'አዲስ',
        top: 'ተወዳጅ',
        trending: 'በመብዛት የሚነሱ',
        all: 'ሁሉም',
        results: (n: number) => `${n} ውጤት`,
        noResults: 'ውጤት አልተገኘም',
        noResultsHint: 'ሌላ ቃል ይሞክሩ ወይም ምድቡን ያጽዱ።',
        reset: 'ማጣሪያውን አጽዳ',
        rules: 'የማህበረሰብ ደንቦች',
        tap: 'ለማየት ይንኩ',
        anon: 'ስለ ማንነት ጥበቃ',
        anonCopy: 'ስምህ ከማሳወቂያው ጋር አይታተምም። አስተዳዳሪው ጽሑፉን ያነባል።',
        archive: 'ሙሉ መዝገብ',
        writeInCat: 'በዚህ ምድብ ጻፍ',
      }
    : {
        title: 'Browse by mood',
        searchLabel: 'Search confessions',
        placeholder: 'Search by word, category or number…',
        clear: 'Clear',
        latest: 'Latest',
        top: 'Most loved',
        trending: 'Trending topics',
        all: 'All',
        results: (n: number) => `${n} result${n === 1 ? '' : 's'}`,
        noResults: 'No results',
        noResultsHint: 'Try another word, or clear the filters.',
        reset: 'Clear filters',
        rules: 'Community rules',
        tap: 'Tap to read',
        anon: 'How anonymity works',
        anonCopy: 'Your name is never shown with a post. Moderators read the text before it goes live.',
        archive: 'Campus archive',
        writeInCat: 'Write in this board',
      };

  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    const matched = allPosts.filter((post) => {
      const catName = categories.find((c) => c.en === post.category || c.am === post.categoryAm)?.slug ?? 'other';
      if (cat && catName !== cat) return false;
      if (!q) return true;
      return (
        post.content.toLowerCase().includes(q) ||
        post.category.toLowerCase().includes(q) ||
        post.categoryAm.includes(q) ||
        String(post.number).includes(q)
      );
    });
    return [...matched].sort((a, b) =>
      sort === 'top' ? totalReactions(b) - totalReactions(a) : b.number - a.number,
    );
  }, [allPosts, cat, q, sort]);

  const searching = q.length > 0 || cat !== null;
  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const post of allPosts) {
      const slug = categories.find((c) => c.en === post.category || c.am === post.categoryAm)?.slug ?? 'other';
      map[slug] = (map[slug] ?? 0) + 1;
    }
    return map;
  }, [allPosts]);

  const reset = () => {
    setQuery('');
    setCat(null);
    haptic('tap');
    inputRef.current?.focus();
  };

  const useTag = (tag: string) => {
    setQuery(tag);
    haptic('tap');
  };

  return (
    <div className="mini-browse">
      <div className="mini-browse-main">
        <div className="browse-search">
          <div className="search-field">
            <IconSearch width={17} height={17} />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
              placeholder={copy.placeholder}
              aria-label={copy.searchLabel}
              enterKeyHint="search"
            />
            {query && (
              <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label={copy.clear}>
                <IconClose width={15} height={15} />
              </button>
            )}
          </div>

          <div className="browse-toolbar">
            <div className="sort-switch" role="group" aria-label={copy.latest}>
              <button type="button" aria-pressed={sort === 'latest'} onClick={() => { haptic('tap'); setSort('latest'); }}>
                {copy.latest}
              </button>
              <button type="button" aria-pressed={sort === 'top'} onClick={() => { haptic('tap'); setSort('top'); }}>
                {copy.top}
              </button>
            </div>
            {searching && results.length > 0 && (
              <span className="browse-count">{copy.results(results.length)}</span>
            )}
            {cat && onCompose && (
              <button type="button" className="browse-write-btn" onClick={() => onCompose(cat)}>
                <IconSend width={14} height={14} />
                <span>{copy.writeInCat}</span>
              </button>
            )}
          </div>

          <div className="chips browse-chips">
            <button type="button" className="chip" data-active={cat === null} onClick={() => { haptic('tap'); setCat(null); }}>
              {copy.all}
            </button>
            {categories.map((c) => (
              <button
                type="button"
                key={c.slug}
                className="chip"
                data-active={cat === c.slug}
                onClick={() => { haptic('tap'); setCat(cat === c.slug ? null : c.slug); }}
              >
                {lang === 'am' ? c.am : c.en}
                <span className="chip-count">{loading ? '·' : (counts[c.slug] ?? 0)}</span>
              </button>
            ))}
          </div>
        </div>

        {!q && (
          <div className="trending-wrap">
            <div className="section-head">
              <h2 className="section-title">
                <IconTrend width={16} height={16} />
                <span>{copy.trending}</span>
              </h2>
            </div>
            <div className="tag-row">
              {TRENDING.map((tag) => (
                <button type="button" className="tag-btn" key={tag} onClick={() => useTag(tag)}>
                  #{tag}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="section-head">
          <h2 className="section-title">{searching ? copy.results(results.length) : copy.title}</h2>
          <span className="section-meta">
            {loading ? <span className="skel skel-inline" aria-hidden="true" /> : copy.archive}
          </span>
        </div>

        {loading ? (
          <ExploreSkeleton
            count={5}
            label={lang === 'am' ? 'ፍለጋ በመጫን ላይ…' : 'Loading confessions…'}
          />
        ) : results.length === 0 ? (
          <div className="browse-empty">
            <span className="browse-empty-mark"><IconSearch width={22} height={22} /></span>
            <strong>{copy.noResults}</strong>
            <p>{copy.noResultsHint}</p>
            <button type="button" className="browse-reset" onClick={reset}>{copy.reset}</button>
          </div>
        ) : (
          <div className="search-results">
            {results.map((post) => {
              const mature = isMature(post);
              const shown = !mature || Boolean(revealedMature[post.id]);
              const parts = snippet(post.content, q);
              const slug = categories.find((c) => c.en === post.category || c.am === post.categoryAm)?.slug ?? 'other';
              const author = post.authorAlias
                ? personaForSeed(`username:${post.authorAlias}`)
                : confessionAuthorPersona(post.id);
              return (
                <article
                  key={post.id}
                  className="result-row"
                  data-cat={slug}
                >
                  <div className="result-top">
                    <UserAvatar look={author.look} size="sm" />
                    <div className="card-ident">
                      <span className="card-author">{author.name}</span>
                      <span className="card-sub">
                        <span className="card-num">#{String(post.number).padStart(4, '0')}</span>
                        <span className="meta-sep" aria-hidden="true">·</span>
                        <span className="result-time">{post.createdAt}</span>
                      </span>
                    </div>
                    <span className="card-tags">
                      <span className="card-cat" data-cat={slug}>{lang === 'am' ? post.categoryAm : post.category}</span>
                      {mature && <span className="card-mature">18+</span>}
                    </span>
                    {mature && (
                      <button
                        type="button"
                        className="mature-eye-btn"
                        data-open={!shown ? false : true}
                        aria-pressed={shown}
                        aria-label={
                          shown
                            ? lang === 'am' ? 'የ18+ ልጥፉን ደብቅ' : 'Hide 18+ confession'
                            : lang === 'am' ? 'የ18+ ልጥፉን አሳይ' : 'Show 18+ confession'
                        }
                        onClick={() => {
                          haptic('tap');
                          setRevealedMature((prev) => ({ ...prev, [post.id]: !prev[post.id] }));
                        }}
                      >
                        {shown ? <IconEyeOff width={15} height={15} /> : <IconEye width={15} height={15} />}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className="result-body-btn"
                    onClick={() => { haptic('tap'); setOpenPost(post); }}
                  >
                    <span className="result-text" data-blurred={!shown || undefined}>
                      {parts.before}
                      {parts.match && <mark>{parts.match}</mark>}
                      {parts.after}
                    </span>
                    <span className="result-foot">
                      <span className="result-metric">
                        <IconHeart width={14} height={14} aria-hidden="true" />
                        <span className="sr-only">{lang === 'am' ? 'ምላሾች' : 'reactions'}</span>
                        <span>{totalReactions(post)}</span>
                      </span>
                      <span className="result-metric">
                        <IconComment width={14} height={14} aria-hidden="true" />
                        <span className="sr-only">{lang === 'am' ? 'አስተያየቶች' : 'comments'}</span>
                        <span>{post.comments}</span>
                      </span>
                      <span className="result-open" aria-hidden="true">
                        <IconChevron width={14} height={14} />
                      </span>
                    </span>
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <section className="mini-browse-rules">
        <div className="section-head">
          <h2 className="section-title">
            <IconShield width={17} height={17} />
            <span>{copy.rules}</span>
          </h2>
        </div>
        <ul className="rules">
          {[
            {
              id: 'names',
              en: ['No names, no identifying details.', 'Confessions about a specific person by name, dorm room or class section get rejected.'],
              am: ['ስሞች አይፈቀዱም።', 'የሚለይ መረጃ ያለው ማሳወቂያ አይታተምም።'],
            },
            {
              id: 'harm',
              en: ['Harassment and threats are removed.', 'Anything that could hurt someone gets escalated, not published.'],
              am: ['ጥቃትና ማስፈራሪያ ይወገዳል።', 'ሰውን የሚጎዳ ነገር አይታተምም።'],
            },
            {
              id: 'review',
              en: ['Everything is reviewed first.', 'A moderator reads each confession before it reaches the channel.'],
              am: ['ሁሉም ከመታተሙ በፊት ይታያል።', 'አስተዳዳሪው ከሰርጡ በፊት ያነባል።'],
            },
          ].map((rule, i) => (
            <li key={rule.id}>
              <button
                type="button"
                className="rule-btn"
                aria-expanded={open === rule.id}
                onClick={() => {
                  haptic('tap');
                  setOpen(open === rule.id ? null : rule.id);
                }}
              >
                <span className="dot">{i + 1}</span>
                <span className="rule-copy">
                  <b>{(lang === 'am' ? rule.am : rule.en)[0]}</b>
                  <span>
                    {open === rule.id
                      ? (lang === 'am' ? rule.am : rule.en)[1]
                      : copy.tap}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>

        <div className="anon-card">
          <h3 className="anon-card-title">
            <IconSparkle width={17} height={17} />
            <span>{copy.anon}</span>
          </h3>
          <p className="anon-card-copy">{copy.anonCopy}</p>
        </div>
      </section>

      {openPost && (
        <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label={`#${openPost.number}`}>
          <div className="sheet search-open-sheet">
            <div className="search-open-head">
              <button type="button" className="icon-btn" onClick={() => setOpenPost(null)} aria-label={copy.clear}>
                <IconClose width={18} height={18} />
              </button>
              <span className="sheet-title">#{String(openPost.number).padStart(4, '0')}</span>
            </div>
            <div className="sheet-body search-open-body">
              <ConfessionCard confession={openPost} lang={lang} onToast={onToast} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
