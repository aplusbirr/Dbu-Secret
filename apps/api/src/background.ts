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

function currentContext(): RequestContext | undefined {
  return (globalThis as unknown as Record<symbol, ContextHolder | undefined>)[REQUEST_CONTEXT]?.get?.();
}

/**
 * How work after the response is kept alive for the current request:
 * "wait-until" on Vercel, "in-process" where the process keeps running anyway.
 */
export function backgroundMode(): 'wait-until' | 'in-process' {
  return typeof currentContext()?.waitUntil === 'function' ? 'wait-until' : 'in-process';
}

export function inBackground(work: Promise<unknown>): void {
  const settled = work.then(
    () => undefined,
    (error: unknown) => {
      console.warn(`[background] ${error instanceof Error ? error.message : String(error)}`);
    },
  );
  const context = currentContext();
  if (context?.waitUntil) {
    context.waitUntil(settled);
  } else if (process.env.VERCEL && !warnedMissingContext) {
    warnedMissingContext = true;
    console.warn('[background] No Vercel request context: work that runs after the response may be cut off.');
  }
}
