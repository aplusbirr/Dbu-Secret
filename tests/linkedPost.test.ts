import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPostByNumber } from '../apps/miniapp/src/api';
import type { Confession } from '../apps/miniapp/src/data';
import { linkFocus, withLinkedPost } from '../apps/miniapp/src/linkedPost';

function post(id: string, number: number): Confession {
  return {
    id,
    number,
    content: `Confession ${number}`,
    category: 'Other',
    categoryAm: 'ሌላ',
    createdAt: '1d',
    reactions: { like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0 },
    comments: 0,
  };
}

describe('a link to a confession the feed has not loaded', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches that one confession by its number', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [{ id: 'old-31', confessionNumber: 31, content: 'An older confession.', createdAt: '2026-11-01T10:00:00.000Z' }],
        total: 1,
        page: 1,
        pageSize: 30,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const found = await loadPostByNumber(31);

    expect(found).toMatchObject({ id: 'old-31', number: 31, content: 'An older confession.' });
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]), 'https://example.test');
    expect(url.searchParams.get('search')).toBe('#31');
  });

  it('finds nothing when the confession is gone', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [], total: 0 }) }));

    expect(await loadPostByNumber(32)).toBeNull();
  });

  it('finds nothing when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    expect(await loadPostByNumber(33)).toBeNull();
  });
});

describe('the linked confession in the feed', () => {
  const newest = post('a', 40);
  const next = post('b', 39);
  const older = post('old', 12);

  it('comes first when the loaded pages do not hold it', () => {
    expect(withLinkedPost([newest, next], older).map((item) => item.id)).toEqual(['old', 'a', 'b']);
  });

  it('never shows twice, and changes nothing without a link', () => {
    const items = [newest, next];
    expect(withLinkedPost(items, next)).toBe(items);
    expect(withLinkedPost(items, null)).toBe(items);
  });

  it('opens a loaded confession at once', () => {
    expect(linkFocus([newest, next], 39, null)).toEqual({ kind: 'open', post: next });
  });

  it('waits for the lookup of a confession that is not loaded, then opens it or gives up', () => {
    expect(linkFocus([newest, next], 12, null)).toEqual({ kind: 'wait' });
    expect(linkFocus([newest, next], 12, { number: 11, post: null })).toEqual({ kind: 'wait' });
    expect(linkFocus([newest, next], 12, { number: 12, post: older })).toEqual({ kind: 'open', post: older });
    expect(linkFocus([newest, next], 12, { number: 12, post: null })).toEqual({ kind: 'missing' });
  });
});
