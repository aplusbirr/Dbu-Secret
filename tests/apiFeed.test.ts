import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadFeed, reportConfession } from '../apps/miniapp/src/api';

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

  describe('report submission', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('rejects a failed server response instead of reporting success', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ error: { message: 'Reports are unavailable.' } }),
      }));

      await expect(reportConfession({
        confessionId: '11111111-1111-4111-8111-111111111111',
        reason: 'harassment',
      })).rejects.toThrow('Reports are unavailable.');
    });

    it('bypasses the short-lived feed cache when explicitly refreshed', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ items: [{ id: 'refresh-1', content: 'First version', createdAt: '2026-12-05T10:00:00Z' }] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ items: [{ id: 'refresh-1', content: 'Updated version', createdAt: '2026-12-05T10:00:00Z' }] }),
        });
      vi.stubGlobal('fetch', fetchMock);

      await loadFeed('refresh-test', true);
      const refreshed = await loadFeed('refresh-test', { force: true });

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(refreshed.items[0]?.content).toBe('Updated version');
    });

    it('requests later feed pages and returns pagination metadata', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ items: [], total: 65, page: 2, pageSize: 30 }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const result = await loadFeed('paging-test', { page: 2 });

      expect(String(fetchMock.mock.calls[0]?.[0])).toContain('page=2');
      expect(result).toMatchObject({ total: 65, page: 2, pageSize: 30, source: 'live' });
    });

    it('sends search terms to the server instead of limiting search to loaded items', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ items: [{ id: 'search-result', content: 'A distant result' }], total: 1 }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const result = await loadFeed('search-test', { search: 'quiet cedar' });

      expect(String(fetchMock.mock.calls[0]?.[0])).toContain('search=quiet+cedar');
      expect(result.items[0]?.id).toBe('search-result');
    });
  });
});
