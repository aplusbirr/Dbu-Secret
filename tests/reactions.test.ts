import { describe, expect, it } from 'vitest';
import type { Reactions } from '../apps/miniapp/src/data';
import { localReactionCounts, readReaction, writeReaction } from '../apps/miniapp/src/storage';

const base: Reactions = { like: 268, love: 115, dislike: 4, haha: 19, sad: 88, cry: 7, vomit: 2 };

describe('reaction tally', () => {
  it('counts a restored reaction on a sample confession', () => {
    writeReaction('demo-1', 'vomit');

    expect(readReaction('demo-1')).toBe('vomit');
    expect(localReactionCounts('demo-1', base)).toEqual({ ...base, vomit: 3 });
  });

  it('leaves the seeded tally alone when nothing is stored', () => {
    expect(localReactionCounts('demo-1', base)).toEqual(base);
  });

  it('does not touch live confessions, whose tally comes from the API', () => {
    writeReaction('clx123abc', 'cry');

    expect(localReactionCounts('clx123abc', base)).toEqual(base);
  });

  it('does not mutate the base tally it was given', () => {
    writeReaction('demo-1', 'like');
    localReactionCounts('demo-1', base);

    expect(base.like).toBe(268);
  });

  it('drops the reaction again when it is removed', () => {
    writeReaction('demo-1', 'cry');
    writeReaction('demo-1', null);

    expect(readReaction('demo-1')).toBeNull();
    expect(localReactionCounts('demo-1', base)).toEqual(base);
  });
});
