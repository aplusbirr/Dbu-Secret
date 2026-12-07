import { categoryBySlug, categoryOf, type Category, type Confession } from './data';

export type BrowseSort = 'latest' | 'top';

export const totalReactions = (post: Confession) =>
  post.reactions.like + post.reactions.love + post.reactions.dislike + post.reactions.haha + post.reactions.sad + post.reactions.cry + post.reactions.vomit;

/**
 * Without a server (preview mode) the feed is this device's demo and own posts, unfiltered.
 * This narrows them the way the server would: by topic, by number or every search word, and by order.
 */
export function previewResults(
  items: Confession[],
  { topic, query, sort }: { topic: string | null; query: string; sort: BrowseSort },
): Confession[] {
  const trimmed = query.trim();
  const number = /^#?(\d+)$/.exec(trimmed);
  const terms = number ? [] : trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  const matched = items.filter((post) => {
    if (topic && categoryOf(post)?.slug !== topic) return false;
    if (number) return post.number === Number(number[1]);
    const haystack = `${post.content} ${post.category} ${post.categoryAm}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
  return sort === 'top' ? [...matched].sort((a, b) => totalReactions(b) - totalReactions(a)) : matched;
}

export interface SnippetPart {
  text: string;
  match: boolean;
}

/* How much of a confession a Browse row carries. The row clamps it to three lines; this keeps the DOM small. */
const SNIPPET_LENGTH = 220;
/* When the first match sits deep in a long confession, the excerpt starts this many characters before it. */
const SNIPPET_LEAD = 40;

/**
 * The words a search highlights. A number search ("25", "#0025") finds a confession
 * by its number, not by its text, so it highlights nothing.
 */
function highlightTerms(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed || /^#?\d+$/.test(trimmed)) return [];
  return trimmed.split(/\s+/).filter(Boolean).slice(0, 8);
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The excerpt a Browse row shows, split into plain and highlighted parts. A long
 * confession starts near its first match so the match is in view.
 */
export function snippetParts(text: string, query: string): SnippetPart[] {
  if (!text) return [];
  const terms = highlightTerms(query);
  // Longer words first, so "exams" wins over "exam" where both would match.
  const pattern = terms.length > 0
    ? new RegExp([...terms].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|'), 'gi')
    : null;

  const first = pattern ? text.search(pattern) : -1;
  let start = 0;
  if (first > SNIPPET_LEAD) {
    start = first - SNIPPET_LEAD;
    // Begin on a whole word.
    const space = text.indexOf(' ', start);
    if (space !== -1 && space < first) start = space + 1;
  }
  const end = Math.min(text.length, start + SNIPPET_LENGTH);
  const excerpt = `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
  if (!pattern) return [{ text: excerpt, match: false }];

  const parts: SnippetPart[] = [];
  let last = 0;
  for (const found of excerpt.matchAll(pattern)) {
    const at = found.index ?? 0;
    if (at > last) parts.push({ text: excerpt.slice(last, at), match: false });
    parts.push({ text: found[0], match: true });
    last = at + found[0].length;
  }
  if (last < excerpt.length) parts.push({ text: excerpt.slice(last), match: false });
  return parts;
}

/** A topic's name without the "· 18+" suffix: the topic shows its own 18+ badge. */
export function topicName(category: Category, lang: 'en' | 'am'): string {
  return (lang === 'am' ? category.am : category.en).replace(/\s*·\s*18\+$/, '');
}

/** A topic's accent colour, as a CSS value (the stylesheet defines one per topic, for light and dark). */
export function topicColor(slug: string | null | undefined): string {
  if (slug === 'love-relationships') return 'var(--cat-love)';
  return slug && categoryBySlug(slug) ? `var(--cat-${slug})` : 'var(--cat-other)';
}

export function confessionCount(count: number, lang: 'en' | 'am'): string {
  const number = count.toLocaleString('en-US');
  if (lang === 'am') return `${number} ${count === 1 ? 'ምስጢር' : 'ምስጢሮች'}`;
  return `${number} ${count === 1 ? 'confession' : 'confessions'}`;
}
