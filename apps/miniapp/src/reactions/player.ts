/* Loads Lottie and the animations when they are about to be needed, once each. */
import type { ReactionKind } from '../data';
import { reactionArt } from './art';

type Lottie = typeof import('lottie-web').default;

let library: Promise<Lottie> | null = null;
const animations = new Map<ReactionKind, Promise<object>>();

/** A failed download is forgotten, so the next tap tries again. */
export function loadAnimation(kind: ReactionKind): Promise<{ lottie: Lottie; data: object }> {
  library ??= import('lottie-web/build/player/lottie_light').then((module) => module.default);
  library.catch(() => (library = null));
  let data = animations.get(kind);
  if (!data) {
    data = reactionArt[kind].load();
    animations.set(kind, data);
    data.catch(() => animations.delete(kind));
  }
  return Promise.all([library, data]).then(([lottie, json]) => ({ lottie, data: json }));
}

let preloaded = false;

/** Fetches everything once the app is idle, unless the phone asks to save data or has animation turned down. */
export function preloadReactions(): void {
  if (preloaded || typeof document === 'undefined') return;
  preloaded = true;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const run = () => {
    for (const kind of Object.keys(reactionArt) as ReactionKind[]) void loadAnimation(kind).catch(() => undefined);
  };
  if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}
