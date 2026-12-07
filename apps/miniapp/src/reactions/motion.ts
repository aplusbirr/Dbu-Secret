/*
 * How each reaction moves when it floats up from its button: the movement of the big emoji, and the particles
 * around it. Everything is transform and opacity only, which phones animate without redrawing the page.
 */
import type { ReactionKind } from '../data';

export type ParticlePattern = 'star' | 'rise' | 'fountain' | 'drip' | 'rain' | 'splash' | 'puff';

export interface BurstSpec {
  /** How long the floating emoji stays, entrance and exit included. */
  ms: number;
  /** The emoji's own movement, repeated while it floats. */
  move: { frames: Keyframe[]; ms: number };
  particles: { pattern: ParticlePattern; count: number; colors: string[]; shape: 'dot' | 'heart' | 'drop' };
}

export const burstSpec: Record<ReactionKind, BurstSpec> = {
  like: {
    ms: 1600,
    move: {
      ms: 800,
      frames: [
        { transform: 'rotate(0deg) scale(1)' },
        { transform: 'rotate(-18deg) scale(0.92)', offset: 0.25 },
        { transform: 'rotate(10deg) scale(1.2)', offset: 0.55 },
        { transform: 'rotate(0deg) scale(1)' },
      ],
    },
    particles: { pattern: 'star', count: 10, colors: ['#ffd54a', '#4aa8ff', '#ffffff'], shape: 'dot' },
  },
  love: {
    ms: 1900,
    // Two quick beats, then a rest, like a heart.
    move: {
      ms: 850,
      frames: [
        { transform: 'scale(1)' },
        { transform: 'scale(1.22)', offset: 0.14 },
        { transform: 'scale(1.02)', offset: 0.28 },
        { transform: 'scale(1.16)', offset: 0.42 },
        { transform: 'scale(1)', offset: 0.62 },
        { transform: 'scale(1)' },
      ],
    },
    particles: { pattern: 'rise', count: 9, colors: ['#ff3b6b', '#ff7a9c', '#ffb3c6'], shape: 'heart' },
  },
  dislike: {
    ms: 1600,
    move: {
      ms: 800,
      frames: [
        { transform: 'translateY(0) rotate(0deg)' },
        { transform: 'translateY(-10px) rotate(12deg)', offset: 0.3 },
        { transform: 'translateY(9px) rotate(-8deg) scale(1.1, 0.9)', offset: 0.55 },
        { transform: 'translateY(0) rotate(0deg)' },
      ],
    },
    particles: { pattern: 'puff', count: 8, colors: ['#9aa6bb', '#c3ccda'], shape: 'dot' },
  },
  haha: {
    ms: 2000,
    move: {
      ms: 460,
      frames: [
        { transform: 'translateY(0) rotate(0deg)' },
        { transform: 'translateY(-11px) rotate(-9deg) scale(0.96, 1.06)', offset: 0.3 },
        { transform: 'translateY(2px) rotate(0deg) scale(1.08, 0.92)', offset: 0.55 },
        { transform: 'translateY(-7px) rotate(8deg)', offset: 0.78 },
        { transform: 'translateY(0) rotate(0deg)' },
      ],
    },
    particles: { pattern: 'fountain', count: 10, colors: ['#4fc3ff', '#a5e1ff'], shape: 'drop' },
  },
  sad: {
    ms: 2000,
    move: {
      ms: 1400,
      frames: [
        { transform: 'translateY(0) rotate(0deg)' },
        { transform: 'translateY(7px) rotate(-6deg) scale(1.03, 0.95)', offset: 0.45 },
        { transform: 'translateY(5px) rotate(-4deg)', offset: 0.7 },
        { transform: 'translateY(0) rotate(0deg)' },
      ],
    },
    particles: { pattern: 'drip', count: 5, colors: ['#5ab8ff', '#bfe6ff'], shape: 'drop' },
  },
  cry: {
    ms: 2100,
    // Sobbing: a fast sideways shudder.
    move: {
      ms: 300,
      frames: [
        { transform: 'translateX(0) scale(1)' },
        { transform: 'translateX(-4px) scale(1.04, 0.97)', offset: 0.25 },
        { transform: 'translateX(4px) scale(0.98, 1.03)', offset: 0.75 },
        { transform: 'translateX(0) scale(1)' },
      ],
    },
    particles: { pattern: 'rain', count: 14, colors: ['#3fa9ff', '#8fd0ff', '#d4efff'], shape: 'drop' },
  },
  vomit: {
    // The longest: the face has to swell before it lets go.
    ms: 3000,
    move: {
      ms: 1500,
      frames: [
        { transform: 'translateY(0) scale(1) rotate(0deg)' },
        { transform: 'translateY(0) scale(1.05, 0.95) rotate(-5deg)', offset: 0.2 },
        { transform: 'translateY(-4px) scale(0.94, 1.08) rotate(4deg)', offset: 0.4 },
        { transform: 'translateY(5px) scale(1.14, 0.9) rotate(0deg)', offset: 0.55 },
        { transform: 'translateY(0) scale(1) rotate(0deg)' },
      ],
    },
    particles: { pattern: 'splash', count: 16, colors: ['#76c92f', '#a6e04e', '#4e9b17'], shape: 'dot' },
  },
};

const at = (x: number, y: number, scale: number, opacity: number, offset?: number, turn = 0): Keyframe => ({
  transform: `translate(${Math.round(x)}px, ${Math.round(y)}px) rotate(${Math.round(turn)}deg) scale(${scale})`,
  opacity,
  ...(offset === undefined ? {} : { offset }),
});

/** Particle `index` of `count`, from the middle of the emoji outwards. No randomness, so every tap looks the same. */
export function particleFrames(pattern: ParticlePattern, index: number, count: number): Keyframe[] {
  const share = count > 1 ? index / (count - 1) : 0.5;
  const side = index % 2 === 0 ? -1 : 1;
  const angle = (index / count) * Math.PI * 2;
  const reach = 46 + (index % 3) * 12;

  if (pattern === 'star' || pattern === 'puff') {
    const far = pattern === 'puff' ? reach * 0.8 : reach;
    const x = Math.cos(angle) * far;
    const y = Math.sin(angle) * far;
    const end = pattern === 'puff' ? 1.6 : 0.2;
    return [at(0, 0, 0.2, 0), at(x * 0.7, y * 0.7, 1.1, 1, 0.35), at(x, y, end, 0)];
  }
  if (pattern === 'rise') {
    const x = (share - 0.5) * 110;
    return [at(x * 0.2, 10, 0.2, 0), at(x * 0.7, -34 - (index % 3) * 10, 1, 1, 0.4), at(x + side * 8, -82 - (index % 4) * 9, 0.7, 0, undefined, side * 18)];
  }
  if (pattern === 'fountain') {
    const x = side * (30 + (index % 5) * 9);
    return [at(side * 22, 0, 0.3, 0, undefined, -side * 60), at(x, -26 - (index % 3) * 8, 1, 1, 0.4, -side * 100), at(x * 1.45, 36, 0.7, 0, undefined, -side * 150)];
  }
  if (pattern === 'drip') {
    const x = side * (14 + (index % 3) * 7);
    return [at(x, 6, 0.2, 0), at(x, 18, 1, 1, 0.35), at(x * 1.05, 70 + (index % 2) * 14, 0.9, 0)];
  }
  if (pattern === 'rain') {
    // Two streams, one from each eye, spreading as they fall.
    const x = side * (18 + (index % 4) * 4);
    return [at(side * 18, 2, 0.4, 0), at(x * 1.3, 24 + (index % 4) * 6, 1, 1, 0.35), at(x * 1.9, 76 + (index % 5) * 9, 0.7, 0)];
  }
  // splash: thrown out of the mouth, then pulled down hard.
  const x = (share - 0.5) * 120;
  return [at(0, 20, 0.5, 0), at(x * 0.55, 30 + (index % 3) * 8, 1.4, 1, 0.3), at(x, 96 + (index % 4) * 12, 0.5, 0)];
}
