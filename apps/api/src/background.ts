/**
 * Lets work started by a request finish after the response is sent.
 *
 * On Vercel a function is frozen as soon as its response goes out, so a
 * promise nobody awaits (a Telegram message, for example) stalls, and its
 * timeout fires when the next request wakes the function: the message is
 * never sent. Vercel's runtime puts a `waitUntil` on each request's context to
 * keep the function running until such work settles. This is the same lookup
 * `waitUntil` from @vercel/functions performs, without that package's other
 * modules and dependencies. Outside Vercel (local runs, tests) there is no
 * context and the promise simply runs on its own.
 */
const REQUEST_CONTEXT = Symbol.for('@vercel/request-context');

type RequestContext = { waitUntil?: (promise: Promise<unknown>) => void };
type ContextHolder = { get?: () => RequestContext | undefined };

let warnedMissingContext = false;

export function inBackground(work: Promise<unknown>): void {
  const settled = work.then(
    () => undefined,
    (error: unknown) => {
      console.warn(`[background] ${error instanceof Error ? error.message : String(error)}`);
    },
  );
  const holder = (globalThis as unknown as Record<symbol, ContextHolder | undefined>)[REQUEST_CONTEXT];
  const context = holder?.get?.();
  if (context?.waitUntil) {
    context.waitUntil(settled);
  } else if (process.env.VERCEL && !warnedMissingContext) {
    warnedMissingContext = true;
    console.warn('[background] No Vercel request context: work that runs after the response may be cut off.');
  }
}
