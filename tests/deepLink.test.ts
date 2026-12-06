import { describe, expect, it } from 'vitest';
import { threadOf } from '../apps/miniapp/src/commentThread';
import { readCommentLink } from '../apps/miniapp/src/deepLink';

const REPLY = '33333333-3333-4333-8333-333333333333';

describe('links that open one comment', () => {
  it('reads the comment a link points to', () => {
    expect(readCommentLink(`?post=12&comment=${REPLY}`)).toBe(REPLY);
    expect(readCommentLink(`?comment=${REPLY}&post=12`)).toBe(REPLY);
  });

  it('ignores a malformed comment link', () => {
    expect(readCommentLink('?post=12&comment=abc')).toBeNull();
    expect(readCommentLink(`?post=12&comment=${REPLY}x`)).toBeNull();
    expect(readCommentLink('?post=12')).toBeNull();
    expect(readCommentLink('')).toBeNull();
  });

  it('ignores a link to a comment that is not in the thread', () => {
    const items = [
      { id: 'c-1', content: 'Top comment', createdAt: '1h' },
      { id: REPLY, content: 'A reply', createdAt: 'just now', parentId: 'c-1', replyToId: 'c-1' },
    ];

    // Nothing to expand or highlight when the comment was removed or never existed.
    expect(threadOf(items, '44444444-4444-4444-8444-444444444444')).toBeNull();
    expect(threadOf(items, REPLY)).toBe('c-1');
  });
});
