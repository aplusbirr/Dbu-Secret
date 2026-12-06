import { afterEach, describe, expect, it, vi } from 'vitest';
import { submitConfession } from '../apps/miniapp/src/api';
import { postingLimitMessage } from '../apps/miniapp/src/postingLimit';

const SUBMISSION = { content: 'A confession long enough to send.', categorySlug: null, language: 'en' as const };

describe('sending a confession', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the server's reason and numbers when a posting limit is reached", async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({
        error: { code: 'too_many_posts', message: 'You have posted 3 confessions in the last 10 minutes.', max: 3, minutes: 10 },
      }),
    }));

    await expect(submitConfession(SUBMISSION)).rejects.toMatchObject({
      message: 'You have posted 3 confessions in the last 10 minutes.',
      code: 'too_many_posts',
      max: 3,
      minutes: 10,
    });
  });

  it('reads a browser post that went to the review queue as waiting, without a number', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: 'c-1', status: 'pending', confessionNumber: null, createdAt: '2026-12-06T08:00:00.000Z' }),
    }));

    await expect(submitConfession(SUBMISSION)).resolves.toMatchObject({ id: 'c-1', status: 'pending', number: 0 });
  });
});

describe('posting limit messages', () => {
  it('explains a burst of posts in Amharic with the real numbers', () => {
    expect(postingLimitMessage({ code: 'too_many_posts', max: 3, minutes: 10 }, 'am')).toBe(
      'በ10 ደቂቃ ውስጥ 3 ምስጢሮችን አትመዋል። ጥቂት ደቂቃዎች ጠብቀው እንደገና ይሞክሩ። ረቂቅዎ እዚህ አለ።',
    );
  });

  it('explains the daily limit in Amharic in hours', () => {
    expect(postingLimitMessage({ code: 'daily_post_limit', max: 10, minutes: 24 * 60 }, 'am')).toBe(
      'በ24 ሰዓት ውስጥ የሚፈቀደውን 10 ምስጢሮች አትመዋል። ቆየት ብለው እንደገና ይሞክሩ። ረቂቅዎ እዚህ አለ።',
    );
  });

  it('leaves other errors and English to the server message', () => {
    expect(postingLimitMessage({ code: 'banned', max: null, minutes: null }, 'am')).toBeNull();
    expect(postingLimitMessage({ code: 'too_many_posts', max: 3, minutes: 10 }, 'en')).toBeNull();
  });
});
