import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadFeed } from '../apps/miniapp/src/api';

describe('published feed media-only entries', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps posts with media even when their caption is empty', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [
          {
            id: 'media-only-1',
            confessionNumber: 14,
            content: '',
            authorAlias: 'Quiet Fox',
            category: { nameEn: 'Campus life', nameAm: 'ካምፓስ' },
            createdAt: '2026-12-05T10:00:00.000Z',
            media: { type: 'image' },
          },
          {
            id: 'invalid-empty',
            confessionNumber: 15,
            content: '',
            media: null,
          },
        ],
      }),
    }));

    const page = await loadFeed();

    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: 'media-only-1',
      content: '',
      authorAlias: 'Quiet Fox',
      media: { type: 'image', url: expect.stringContaining('/media-only-1/media') },
    });
  });
});
