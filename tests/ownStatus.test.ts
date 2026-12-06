import { describe, expect, it } from 'vitest';
import { commentCountsFrom, mergeServerStatuses } from '../apps/miniapp/src/ownStatus';
import type { OwnConfession } from '../apps/miniapp/src/storage';

const own = (id: string, status: OwnConfession['status'], number = 0): OwnConfession => ({
  id,
  number,
  content: 'A confession long enough to send.',
  category: 'Other',
  categoryAm: 'ሌላ',
  categorySlug: null,
  createdAt: '2026-12-06T08:00:00.000Z',
  status,
});

describe('mergeServerStatuses', () => {
  it('marks a waiting post published, with the number it was given', () => {
    expect(mergeServerStatuses([own('a', 'pending')], [{ id: 'a', status: 'published', confessionNumber: 12 }])).toEqual([
      { id: 'a', patch: { status: 'published', number: 12 } },
    ]);
  });

  it('shows rejected and removed posts as not published', () => {
    expect(
      mergeServerStatuses(
        [own('a', 'pending'), own('b', 'published', 4)],
        [
          { id: 'a', status: 'rejected', confessionNumber: null },
          { id: 'b', status: 'removed', confessionNumber: 4 },
        ],
      ),
    ).toEqual([
      { id: 'a', patch: { status: 'rejected', number: 0 } },
      { id: 'b', patch: { status: 'rejected', number: 4 } },
    ]);
  });

  it('shows a post under review as waiting', () => {
    expect(mergeServerStatuses([own('a', 'published', 3)], [{ id: 'a', status: 'under_review', confessionNumber: 3 }])).toEqual([
      { id: 'a', patch: { status: 'pending', number: 3 } },
    ]);
  });

  it('leaves alone posts the server does not list and posts that have not changed', () => {
    expect(
      mergeServerStatuses(
        [own('a', 'pending'), own('b', 'published', 7)],
        [
          { id: 'b', status: 'published', confessionNumber: 7 },
          { id: 'someone-else', status: 'published', confessionNumber: 9 },
        ],
      ),
    ).toEqual([]);
  });
});

describe('comment counts from the server', () => {
  it('keeps each count the server gave, and nothing for a confession without one', () => {
    expect(commentCountsFrom([
      { id: 'c-1', status: 'published', confessionNumber: 12, comments: 8 },
      { id: 'c-2', status: 'pending', confessionNumber: null },
    ])).toEqual({ 'c-1': 8 });
  });
});
