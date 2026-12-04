import { describe, expect, it } from 'vitest';
import { appendComment, readComments } from '../apps/miniapp/src/storage';

describe('local comments', () => {
  it('keeps the reader as author after a reload', () => {
    appendComment('demo-1', { id: 'local-1', content: 'QA reply', createdAt: '2026-12-03T10:00:00.000Z' });

    const [comment] = readComments('demo-1');
    expect(comment.mine).toBe(true);
    expect(comment.content).toBe('QA reply');
  });

  it('keeps a confessor reply labelled as the confessor, not as you', () => {
    appendComment('demo-1', {
      id: 'local-2',
      content: 'Author note',
      createdAt: '2026-12-03T10:01:00.000Z',
      asConfessor: true,
    });

    const [comment] = readComments('demo-1');
    expect(comment.asConfessor).toBe(true);
    expect(comment.mine).toBe(false);
  });

  it('scopes comments to their own confession and preserves order', () => {
    appendComment('demo-1', { id: 'a', content: 'first', createdAt: '2026-12-03T10:00:00.000Z' });
    appendComment('demo-1', { id: 'b', content: 'second', createdAt: '2026-12-03T10:02:00.000Z' });
    appendComment('demo-2', { id: 'c', content: 'other', createdAt: '2026-12-03T10:03:00.000Z' });

    expect(readComments('demo-1').map((c) => c.content)).toEqual(['first', 'second']);
    expect(readComments('demo-2').map((c) => c.content)).toEqual(['other']);
    expect(readComments('demo-3')).toEqual([]);
  });
});
