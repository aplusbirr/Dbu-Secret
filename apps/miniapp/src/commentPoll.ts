import type { CommentItem } from './data';

/** A running live check of one comment thread. */
export interface CommentPoll {
  /** Checks at once if the app is on screen and no check is running (for example on coming back to the app). */
  poke(): void;
  /** Ends the checks for good. An answer still on its way is dropped. */
  stop(): void;
}

/**
 * Asks for new comments every `everyMs` while `visible()` says the app is on screen, from the server's `pollFrom`,
 * moving on to each answer's. Never runs two checks at once. A failed check keeps its place, so the next one asks
 * again from the same time and nothing written meanwhile is skipped.
 */
export function startCommentPoll(options: {
  pollFrom: string;
  load: (since: string) => Promise<{ items: CommentItem[]; pollFrom: string | null }>;
  onItems: (items: CommentItem[]) => void;
  everyMs: number;
  visible: () => boolean;
}): CommentPoll {
  let from = options.pollFrom;
  let running = false;
  let stopped = false;

  const check = async () => {
    if (stopped || running || !options.visible()) return;
    running = true;
    try {
      const answer = await options.load(from);
      if (stopped) return;
      if (answer.pollFrom) from = answer.pollFrom;
      if (answer.items.length > 0) options.onItems(answer.items);
    } catch {
      // No connection or a server hiccup: the next check asks again from the same place.
    } finally {
      running = false;
    }
  };

  // The global timers, not window.*, so this also runs under the tests' node environment.
  const timer = setInterval(() => void check(), options.everyMs);
  return {
    poke: () => void check(),
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}
