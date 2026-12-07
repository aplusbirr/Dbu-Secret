import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakeWindow = globalThis.window as unknown as {
  Telegram?: { WebApp?: { initData: string } };
};

describe('Telegram feed fallback', () => {
  beforeEach(async () => {
    vi.resetModules();
    fakeWindow.Telegram = { WebApp: { initData: 'signed-launch-data' } };
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  });

  afterEach(() => {
    delete fakeWindow.Telegram;
    vi.unstubAllGlobals();
  });

  it('does not replace a failed live feed with sample confessions', async () => {
    const { loadFeed } = await import('../apps/miniapp/src/api');

    const result = await loadFeed();

    expect(result).toMatchObject({ items: [], source: 'error', total: 0 });
  });

  it('keeps saved posts visible when the live feed is unavailable', async () => {
    window.localStorage.setItem('dbu-feed-cache-v1:all', JSON.stringify([
      {
        id: 'saved-live-post',
        number: 7,
        content: 'Previously loaded live post',
        category: 'Other',
        categoryAm: 'ሌላ',
        createdAt: 'now',
        reactions: { like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0 },
        comments: 0,
      },
    ]));
    const { loadFeed } = await import('../apps/miniapp/src/api');

    const result = await loadFeed();

    expect(result.source).toBe('error');
    expect(result.items.map((item) => item.id)).toEqual(['saved-live-post']);
  });
});
