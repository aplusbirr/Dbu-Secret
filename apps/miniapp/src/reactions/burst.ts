/*
 * The big animated reaction that floats above a button after a tap. It lives on <body>, so no card can clip it,
 * ignores touches, and removes itself.
 *
 * Fallbacks: the still picture shows at once and stays if the animation can't be loaded; with reduced motion the
 * picture only fades; a browser without element.animate shows nothing and the button works as before.
 */
import type { ReactionKind } from '../data';
import { reactionArt } from './art';
import { burstSpec, particleFrames } from './motion';
import { loadAnimation } from './player';

const SIZE = 120;
const MAX_ON_SCREEN = 3;
const live = new Map<Element, () => void>();

export function playBurst(anchor: HTMLElement, kind: ReactionKind): void {
  if (typeof anchor.animate !== 'function') return;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const spec = burstSpec[kind];
  const ms = calm ? 800 : spec.ms;

  // A repeated tap starts over instead of stacking, and a burst of taps keeps only the newest few.
  live.get(anchor)?.();
  while (live.size >= MAX_ON_SCREEN) live.values().next().value?.();

  const from = anchor.getBoundingClientRect();
  const half = SIZE / 2;
  const startX = from.left + from.width / 2;
  const startY = from.top + from.height / 2;
  const x = Math.min(Math.max(startX, half + 8), window.innerWidth - half - 8);
  const y = Math.max(startY - half - 34, half + 8);
  const dx = startX - x;
  const dy = startY - y;

  const element = (className: string, parent: HTMLElement) => {
    const child = document.createElement('span');
    child.className = className;
    parent.appendChild(child);
    return child;
  };

  const root = element('rx-burst', document.body);
  root.dataset.kind = kind;
  root.setAttribute('aria-hidden', 'true');
  root.style.left = `${x - half}px`;
  root.style.top = `${y - half}px`;

  const glow = element('rx-glow', root);
  const flight = element('rx-flight', root);
  const body = element('rx-body', flight);
  const still = document.createElement('img');
  still.src = reactionArt[kind].still;
  still.alt = '';
  body.appendChild(still);

  let alive = true;
  let player: { destroy(): void } | null = null;
  const remove = () => {
    if (!alive) return;
    alive = false;
    window.clearTimeout(timer);
    player?.destroy();
    root.remove();
    if (live.get(anchor) === remove) live.delete(anchor);
  };
  const timer = window.setTimeout(remove, ms);
  live.set(anchor, remove);

  if (calm) {
    flight.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: ms, fill: 'both' });
    return;
  }

  // Springs out of the button with 3D perspective lift, floats, then drifts up and away.
  const rest = (scale: number, lift = 0, z = 0) => `perspective(480px) translate3d(0px, ${lift}px, ${z}px) scale(${scale})`;
  flight.animate(
    [
      { transform: `perspective(480px) translate3d(${dx}px, ${dy}px, -40px) scale(0.22)`, opacity: 0, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' },
      { transform: rest(1.22, -10, 26), opacity: 1, offset: 240 / ms, easing: 'ease-in-out' },
      { transform: rest(0.95, 3, 8), opacity: 1, offset: 380 / ms, easing: 'ease-in-out' },
      { transform: rest(1.03, 0, 14), opacity: 1, offset: 500 / ms },
      { transform: rest(1.03, 0, 14), opacity: 1, offset: 1 - 320 / ms, easing: 'ease-in' },
      { transform: rest(0.58, -38, -20), opacity: 0 },
    ],
    { duration: ms, fill: 'both' },
  );
  body.animate(spec.move.frames, { duration: spec.move.ms, delay: 240, iterations: Math.max(1, Math.floor((ms - 520) / spec.move.ms)), easing: 'ease-in-out' });
  glow.animate(
    [
      { transform: 'scale(0.3)', opacity: 0 },
      { transform: 'scale(1.22)', opacity: 0.92, offset: 0.2 },
      { transform: 'scale(1.02)', opacity: 0.65, offset: 0.7 },
      { transform: 'scale(1.38)', opacity: 0 },
    ],
    { duration: ms, fill: 'both' },
  );

  // Volumetric 3D liquid stream under the mouth for vomit.
  if (kind === 'vomit') {
    const jet = element('rx-vomit-jet', root);
    jet.animate(
      [
        { transform: 'translate(-50%, 6px) scale3d(0.2, 0.1, 1)', opacity: 0 },
        { transform: 'translate(-50%, 16px) scale3d(0.95, 0.85, 1)', opacity: 0.95, offset: 0.22 },
        { transform: 'translate(-50%, 24px) scale3d(1.18, 1.25, 1)', opacity: 0.95, offset: 0.55 },
        { transform: 'translate(-50%, 42px) scale3d(0.85, 1.05, 1)', opacity: 0 },
      ],
      { duration: 1550, delay: 380, easing: 'cubic-bezier(0.2, 0.8, 0.35, 1)', fill: 'both' },
    );
  }

  // Extra 3D sparkle glints for celebratory reactions.
  if (kind === 'haha' || kind === 'like' || kind === 'love') {
    for (let s = 0; s < 4; s += 1) {
      const sparkle = element('rx-particle rx-sparkle', root);
      sparkle.style.color = kind === 'love' ? '#ffd1df' : '#fff3a1';
      sparkle.animate(particleFrames('star', s * 2 + 1, 8), {
        duration: 850 + s * 90,
        delay: 260 + s * 95,
        easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)',
        fill: 'both',
      });
    }
  }

  const { count, colors, pattern, shape } = spec.particles;
  for (let i = 0; i < count; i += 1) {
    const particle = element(`rx-particle rx-${shape}`, root);
    particle.style.color = colors[i % colors.length] ?? '';
    particle.animate(particleFrames(pattern, i, count), {
      duration: 800 + (i % 4) * 110,
      delay: 220 + (i % 8) * (pattern === 'rain' || pattern === 'drip' || pattern === 'splash' ? 120 : 28),
      easing: 'cubic-bezier(0.25, 0.6, 0.45, 1)',
      fill: 'both',
    });
  }

  void loadAnimation(kind)
    .then(({ lottie, data }) => {
      if (!alive) return;
      const stage = element('rx-lottie', body);
      // Lottie writes into the data it is given, so each play gets its own copy.
      const animation = lottie.loadAnimation({ container: stage, renderer: 'svg', loop: true, autoplay: true, animationData: structuredClone(data) });
      player = animation;
      still.remove();
    })
    .catch(() => undefined);
}
