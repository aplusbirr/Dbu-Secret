import { describe, expect, it } from 'vitest';
import { holdReadingPosition } from '../apps/miniapp/src/readingPosition';

interface FakeRow {
  id: string;
  top: number;
}

/** A scrolling list whose top edge sits at 100px, with 60px-tall rows a test can move between hold and restore. */
function box(scrollTop: number, rows: FakeRow[]) {
  const state = { rows };
  const list = {
    scrollTop,
    getBoundingClientRect: () => ({ top: 100 }),
    querySelectorAll: () =>
      state.rows.map((row) => ({ id: row.id, getBoundingClientRect: () => ({ top: row.top, bottom: row.top + 60 }) })),
  };
  return { list, state };
}

describe('holding the reading position', () => {
  it('scrolls by however far the first comment on screen moved', () => {
    const { list, state } = box(300, [{ id: 'comment-a', top: 20 }, { id: 'comment-b', top: 90 }]);
    const restore = holdReadingPosition(list);
    state.rows = [{ id: 'comment-new', top: 20 }, { id: 'comment-a', top: 100 }, { id: 'comment-b', top: 170 }];
    restore();
    expect(list.scrollTop).toBe(380);
  });

  it('lets new comments come into view at the very top', () => {
    const { list, state } = box(0, [{ id: 'comment-a', top: 100 }]);
    const restore = holdReadingPosition(list);
    state.rows = [{ id: 'comment-new', top: 100 }, { id: 'comment-a', top: 160 }];
    restore();
    expect(list.scrollTop).toBe(0);
  });

  it('leaves the list alone when the comment it held is gone', () => {
    const { list, state } = box(300, [{ id: 'comment-a', top: 90 }]);
    const restore = holdReadingPosition(list);
    state.rows = [{ id: 'comment-b', top: 170 }];
    restore();
    expect(list.scrollTop).toBe(300);
  });

  it('does nothing without a list', () => {
    expect(() => holdReadingPosition(null)()).not.toThrow();
  });
});
