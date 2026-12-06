import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadFeed, loadTopics } from '../apps/miniapp/src/api';
import { confessionCount, previewResults, snippetParts, topicColor, topicName } from '../apps/miniapp/src/browse';
import { categoryBySlug, emptyReactions, type Confession } from '../apps/miniapp/src/data';

const emptyPage = () => ({ ok: true, json: async () => ({ items: [], total: 0, page: 1, pageSize: 30 }) });

describe('Browse requests', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks the server for the most-reacted confessions when sorting by popular', async () => {
    const fetchMock = vi.fn().mockResolvedValue(emptyPage());
    vi.stubGlobal('fetch', fetchMock);

    await loadFeed('funny', { sort: 'top' });

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]), 'https://mini.test');
    expect(url.searchParams.get('sort')).toBe('top');
    expect(url.searchParams.get('category')).toBe('funny');
  });

  it('keeps the newest and the popular lists apart in its short memory', async () => {
    const fetchMock = vi.fn().mockResolvedValue(emptyPage());
    vi.stubGlobal('fetch', fetchMock);

    await loadFeed('family');
    await loadFeed('family', { sort: 'top' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain('sort=');
  });

  it('reads how many confessions each topic holds, and the total', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ total: 9, topics: [{ slug: 'crush', count: 4 }, { slug: 'funny', count: 5 }] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadTopics()).resolves.toEqual({ total: 9, counts: { crush: 4, funny: 5 } });
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/confessions\/topics$/);
  });

  it('answers null when the counts cannot be loaded, so the topics show without numbers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) }));

    await expect(loadTopics({ force: true })).resolves.toBeNull();
  });
});

describe('search snippets', () => {
  it('marks every search word wherever it appears, ignoring case', () => {
    expect(snippetParts('Exam week: my exam notes vanished', 'exam notes')).toEqual([
      { text: 'Exam', match: true },
      { text: ' week: my ', match: false },
      { text: 'exam', match: true },
      { text: ' ', match: false },
      { text: 'notes', match: true },
      { text: ' vanished', match: false },
    ]);
  });

  it('starts a long confession near the first match, so the match is in view', () => {
    const text = `${'a '.repeat(100)}the dorm was quiet ${'b '.repeat(100)}`;

    const parts = snippetParts(text, 'dorm');

    expect(parts[0]?.text.startsWith('…a')).toBe(true);
    expect(parts.find((part) => part.match)?.text).toBe('dorm');
    expect(parts.map((part) => part.text).join('').indexOf('dorm')).toBeLessThan(60);
    expect(parts.at(-1)?.text.endsWith('…')).toBe(true);
  });

  it('shows the opening of the confession for a #number search, with nothing marked', () => {
    expect(snippetParts('Seen at gate 25 today', '#25')).toEqual([{ text: 'Seen at gate 25 today', match: false }]);
    expect(snippetParts('Seen at gate 25 today', '25')).toEqual([{ text: 'Seen at gate 25 today', match: false }]);
  });

  it('treats symbols in a search as plain text', () => {
    expect(() => snippetParts('I love (maths)', 'c++ (maths')).not.toThrow();
    expect(snippetParts('I love c++', 'c++')).toEqual([
      { text: 'I love ', match: false },
      { text: 'c++', match: true },
    ]);
  });

  it('has nothing to show for a photo or video confession without words', () => {
    expect(snippetParts('', 'exam')).toEqual([]);
  });
});

describe('topic labels', () => {
  it('drops the 18+ suffix from the name, since the topic shows its own 18+ badge', () => {
    expect(topicName(categoryBySlug('sex')!, 'en')).toBe('Love & Sex');
    expect(topicName(categoryBySlug('sex')!, 'am')).toBe('ፍቅርና ጾታ');
    expect(topicName(categoryBySlug('crush')!, 'en')).toBe('Crush');
  });

  it('gives each topic its own accent colour', () => {
    expect(topicColor('school')).toBe('var(--cat-school)');
    expect(topicColor('love-relationships')).toBe('var(--cat-love)');
    expect(topicColor('mystery')).toBe('var(--cat-other)');
    expect(topicColor(undefined)).toBe('var(--cat-other)');
  });

  it('counts confessions in both languages', () => {
    expect(confessionCount(1, 'en')).toBe('1 confession');
    expect(confessionCount(12, 'en')).toBe('12 confessions');
    expect(confessionCount(1200, 'en')).toBe('1,200 confessions');
    expect(confessionCount(12, 'am')).toBe('12 ምስጢሮች');
  });
});

describe('preview results (no server: demo and this device’s own posts)', () => {
  const post = (id: string, fields: Partial<Confession>): Confession => ({
    id,
    number: 1,
    content: '',
    category: 'School',
    categoryAm: 'ትምህርት',
    createdAt: 'now',
    reactions: emptyReactions(),
    comments: 0,
    ...fields,
  });
  const posts = [
    post('a', { number: 3, content: 'Exam stress again' }),
    post('b', { number: 2, content: 'My crush smiled', category: 'Crush', categoryAm: 'የልብ ስሜት', reactions: { ...emptyReactions(), like: 9 } }),
    post('c', { number: 1, content: 'Exam results are out', reactions: { ...emptyReactions(), haha: 4 } }),
  ];
  const ids = (list: Confession[]) => list.map((item) => item.id);

  it('keeps the chosen topic and every search word, as the server does', () => {
    expect(ids(previewResults(posts, { topic: 'school', query: 'exam', sort: 'latest' }))).toEqual(['a', 'c']);
    expect(ids(previewResults(posts, { topic: null, query: 'EXAM out', sort: 'latest' }))).toEqual(['c']);
    expect(ids(previewResults(posts, { topic: 'crush', query: 'exam', sort: 'latest' }))).toEqual([]);
  });

  it('finds a confession by its number', () => {
    expect(ids(previewResults(posts, { topic: null, query: '#0002', sort: 'latest' }))).toEqual(['b']);
  });

  it('lists the most-reacted first for popular', () => {
    expect(ids(previewResults(posts, { topic: null, query: '', sort: 'top' }))).toEqual(['b', 'c', 'a']);
  });
});
