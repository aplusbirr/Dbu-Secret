import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { REACTION_KINDS } from '../packages/validation/src/index';
import { ReactionBadge } from '../apps/miniapp/src/components/Reactions';
import { reactionArt } from '../apps/miniapp/src/reactions/art';
import { burstSpec, particleFrames } from '../apps/miniapp/src/reactions/motion';
import { createReactionSync, HOLD_MS } from '../apps/miniapp/src/reactions/sync';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, no) => {
    resolve = ok;
    reject = no;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('reaction art', () => {
  it('has a still picture and an animation for every reaction the server accepts', async () => {
    for (const kind of REACTION_KINDS) {
      expect(reactionArt[kind].still).toBeTruthy();
      const data = (await reactionArt[kind].load()) as { layers: unknown[] };
      expect(data.layers.length).toBeGreaterThan(0);
    }
  });

  it('draws each badge from its still picture', () => {
    for (const kind of REACTION_KINDS) {
      const html = renderToStaticMarkup(createElement(ReactionBadge, { kind }));
      expect(html).toContain(`rbadge-${kind}`);
      expect(html).toContain('<img');
    }
  });
});

describe('reaction bursts', () => {
  it('gives every reaction its own movement', () => {
    const moves = REACTION_KINDS.map((kind) => JSON.stringify(burstSpec[kind].move));
    expect(new Set(moves).size).toBe(REACTION_KINDS.length);
  });

  it('ends every particle invisible, so nothing is left on screen', () => {
    for (const kind of REACTION_KINDS) {
      const { particles } = burstSpec[kind];
      for (let i = 0; i < particles.count; i += 1) {
        expect(particleFrames(particles.pattern, i, particles.count).at(-1)?.opacity).toBe(0);
      }
    }
  });
});

describe('reaction requests', () => {
  it('sends quick taps one at a time, in the order they were made', async () => {
    const first = deferred<string>();
    const sent: string[] = [];
    const sync = createReactionSync<string>(() => 0);
    const a = sync.send(() => {
      sent.push('like');
      return first.promise;
    });
    const b = sync.send(async () => {
      sent.push('love');
      return 'love-answer';
    });
    await tick();
    expect(sent).toEqual(['like']);
    first.resolve('like-answer');
    // The older answer is already out of date, so the card must not apply it.
    expect(await a).toBeNull();
    expect(await b).toBe('love-answer');
    expect(sent).toEqual(['like', 'love']);
  });

  it('still sends the next tap when one fails', async () => {
    const sync = createReactionSync<string>(() => 0);
    const a = sync.send(() => Promise.reject(new Error('offline')));
    const b = sync.send(async () => 'ok');
    await expect(a).rejects.toThrow('offline');
    expect(await b).toBe('ok');
  });

  it('ignores feed counts while a tap is unanswered and while the feed cache may still be old', async () => {
    let now = 1_000;
    const answer = deferred<string>();
    const sync = createReactionSync<string>(() => now);
    expect(sync.canAdopt()).toBe(true);
    const request = sync.send(() => answer.promise);
    expect(sync.canAdopt()).toBe(false);
    answer.resolve('ok');
    await request;
    expect(sync.canAdopt()).toBe(false);
    now += HOLD_MS;
    expect(sync.canAdopt()).toBe(true);
  });
});
