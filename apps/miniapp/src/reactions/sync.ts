/*
 * Keeps one card's reaction requests and counts consistent.
 *
 * Quick taps are sent one after another, because the server toggles: arriving out of order would leave the wrong
 * reaction. Only the newest answer is applied. Counts from the feed's own refresh are ignored while a tap is
 * unanswered and for a minute after, since the shared feed cache can still hold the numbers from before it.
 */

/** The feed is cached for up to a minute (s-maxage=10, stale-while-revalidate=50). */
export const HOLD_MS = 60_000;

export function createReactionSync<T>(now: () => number = Date.now) {
  let tail: Promise<unknown> = Promise.resolve();
  let latest = 0;
  let waiting = 0;
  let answeredAt = -Infinity;

  return {
    /** Runs `request` after the ones before it. Resolves to null when a later tap has made its answer stale. */
    send(request: () => Promise<T>): Promise<T | null> {
      const turn = ++latest;
      waiting += 1;
      const result = tail.then(request).finally(() => {
        waiting -= 1;
        answeredAt = now();
      });
      tail = result.catch(() => undefined);
      return result.then((value) => (turn === latest ? value : null));
    },
    canAdopt(): boolean {
      return waiting === 0 && now() - answeredAt >= HOLD_MS;
    },
  };
}
