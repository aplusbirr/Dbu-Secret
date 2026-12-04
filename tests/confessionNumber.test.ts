import { describe, expect, it } from 'vitest';
import { demoFeed } from '../apps/miniapp/src/data';
import { demoQueue, demoReports } from '../apps/miniapp/src/adminData';
import { addOwnConfession } from '../apps/miniapp/src/storage';
import { loadFeed } from '../apps/miniapp/src/api';

describe('confession numbering', () => {
  it('starts demo feed confession numbers from 1', () => {
    const numbers = demoFeed.map((item) => item.number);
    expect(Math.min(...numbers)).toBe(1);
    expect(numbers[numbers.length - 1]).toBe(1);
    expect(numbers[0]).toBe(demoFeed.length);
    expect(numbers).toEqual(Array.from({ length: demoFeed.length }, (_, idx) => demoFeed.length - idx));
  });

  it('continues numbering sequentially in demo queue and preview feed', async () => {
    const maxFeed = demoFeed[0]!.number;
    expect(demoQueue.map((item) => item.number)).toEqual([maxFeed + 5, maxFeed + 4, maxFeed + 3, maxFeed + 2, maxFeed + 1]);
    expect(demoReports.every((report) => report.number >= 1)).toBe(true);

    addOwnConfession({
      id: 'local-1',
      number: 0,
      content: 'First local confession',
      category: 'Other',
      categoryAm: 'ሌላ',
      categorySlug: 'other',
      createdAt: '2026-12-04T10:00:00.000Z',
      status: 'pending',
    });
    addOwnConfession({
      id: 'local-2',
      number: 0,
      content: 'Second local confession',
      category: 'Other',
      categoryAm: 'ሌላ',
      categorySlug: 'other',
      createdAt: '2026-12-04T10:05:00.000Z',
      status: 'pending',
    });

    const feed = await loadFeed();
    expect(feed.source).toBe('preview');
    expect(feed.items[0]?.number).toBe(maxFeed + 2);
    expect(feed.items[1]?.number).toBe(maxFeed + 1);
  });
});
