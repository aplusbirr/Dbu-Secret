/*
 * How each reaction moves when it floats up from its button: the movement of the big emoji, and the particles
 * around it. Everything is transform and opacity only, which phones animate without redrawing the page.
 */
import type { ReactionKind } from '../data';

export type ParticlePattern = 'star' | 'rise' | 'fountain' | 'drip' | 'rain' | 'splash' | 'puff';

export interface BurstSpec {
  /** How long the floating emoji stays, entrance and exit included. */
  ms: number;
  /** The emoji's own 3D movement, repeated while it floats. */
  move: { frames: Keyframe[]; ms: number };
  particles: { pattern: ParticlePattern; count: number; colors: string[]; shape: 'dot' | 'heart' | 'drop' | 'blob' };
}

export const burstSpec: Record<ReactionKind, BurstSpec> = {
  like: {
    ms: 1750,
    move: {
      ms: 820,
      frames: [
        { transform: 'perspective(460px) rotateY(0deg) rotateZ(0deg) scale3d(1, 1, 1)' },
        { transform: 'perspective(460px) rotateX(12deg) rotateY(-22deg) rotateZ(-18deg) scale3d(0.94, 0.94, 1)', offset: 0.24 },
        { transform: 'perspective(460px) translateZ(18px) rotateX(-10deg) rotateY(16deg) rotateZ(12deg) scale3d(1.24, 1.24, 1)', offset: 0.54 },
        { transform: 'perspective(460px) rotateY(0deg) rotateZ(0deg) scale3d(1, 1, 1)' },
      ],
    },
    particles: { pattern: 'star', count: 12, colors: ['#ffd54a', '#4aa8ff', '#ffffff'], shape: 'dot' },
  },
  love: {
    ms: 2000,
    // Two quick 3D heartbeats, then a rest, like a real pulsing heart.
    move: {
      ms: 860,
      frames: [
        { transform: 'perspective(460px) scale3d(1, 1, 1) rotateY(0deg)' },
        { transform: 'perspective(460px) translateZ(20px) scale3d(1.26, 1.26, 1) rotateY(-12deg)', offset: 0.14 },
        { transform: 'perspective(460px) scale3d(1.02, 1.02, 1) rotateY(4deg)', offset: 0.28 },
        { transform: 'perspective(460px) translateZ(24px) scale3d(1.22, 1.22, 1) rotateY(12deg)', offset: 0.44 },
        { transform: 'perspective(460px) scale3d(1, 1, 1) rotateY(0deg)', offset: 0.64 },
        { transform: 'perspective(460px) scale3d(1, 1, 1) rotateY(0deg)' },
      ],
    },
    particles: { pattern: 'rise', count: 11, colors: ['#ff2e63', '#ff7597', '#ffb3c6'], shape: 'heart' },
  },
  dislike: {
    ms: 1700,
    move: {
      ms: 800,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) rotateZ(0deg)' },
        { transform: 'perspective(460px) translate3d(0, -10px, 8px) rotateX(-14deg) rotateY(16deg) rotateZ(12deg)', offset: 0.28 },
        { transform: 'perspective(460px) translate3d(0, 11px, 14px) rotateX(20deg) rotateY(-12deg) rotateZ(-9deg) scale3d(1.12, 0.9, 1)', offset: 0.56 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) rotateZ(0deg)' },
      ],
    },
    particles: { pattern: 'puff', count: 10, colors: ['#8e9cb2', '#c3ccda', '#5b677d'], shape: 'dot' },
  },
  haha: {
    ms: 2200,
    // Expressive 3D head-back laugh rocking side to side like Telegram reactions.
    move: {
      ms: 480,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg) rotateZ(0deg) scale3d(1, 1, 1)' },
        { transform: 'perspective(460px) translate3d(-2px, -12px, 16px) rotateX(-16deg) rotateY(-22deg) rotateZ(-14deg) scale3d(0.95, 1.08, 1)', offset: 0.26 },
        { transform: 'perspective(460px) translate3d(0, 4px, 10px) rotateX(10deg) rotateY(0deg) rotateZ(0deg) scale3d(1.12, 0.9, 1)', offset: 0.52 },
        { transform: 'perspective(460px) translate3d(2px, -10px, 16px) rotateX(-14deg) rotateY(22deg) rotateZ(12deg) scale3d(0.96, 1.07, 1)', offset: 0.78 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg) rotateZ(0deg) scale3d(1, 1, 1)' },
      ],
    },
    particles: { pattern: 'fountain', count: 14, colors: ['#35b9ff', '#8ee0ff', '#1685e5'], shape: 'drop' },
  },
  sad: {
    ms: 2050,
    move: {
      ms: 1400,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) rotateZ(0deg)' },
        { transform: 'perspective(460px) translate3d(0, 8px, 10px) rotateX(18deg) rotateY(-12deg) rotateZ(-7deg) scale3d(1.04, 0.94, 1)', offset: 0.44 },
        { transform: 'perspective(460px) translate3d(0, 6px, 8px) rotateX(12deg) rotateY(8deg) rotateZ(-4deg)', offset: 0.72 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) rotateZ(0deg)' },
      ],
    },
    particles: { pattern: 'drip', count: 7, colors: ['#42b2ff', '#bfe6ff'], shape: 'drop' },
  },
  cry: {
    ms: 2200,
    // Sobbing: fast 3D shudder with forward head tilt.
    move: {
      ms: 320,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateY(0deg) scale3d(1, 1, 1)' },
        { transform: 'perspective(460px) translate3d(-5px, 2px, 12px) rotateX(12deg) rotateY(-14deg) scale3d(1.06, 0.96, 1)', offset: 0.25 },
        { transform: 'perspective(460px) translate3d(5px, 2px, 12px) rotateX(12deg) rotateY(14deg) scale3d(0.97, 1.05, 1)', offset: 0.75 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateY(0deg) scale3d(1, 1, 1)' },
      ],
    },
    particles: { pattern: 'rain', count: 16, colors: ['#3fa9ff', '#8fd0ff', '#d4efff'], shape: 'drop' },
  },
  vomit: {
    // Swells and leans forward in 3D before unleashing a volumetric vomit splash.
    ms: 3000,
    move: {
      ms: 1450,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg) rotateZ(0deg) scale3d(1, 1, 1)' },
        { transform: 'perspective(460px) translate3d(0, -2px, 6px) rotateX(-14deg) rotateY(-12deg) rotateZ(-6deg) scale3d(1.08, 0.93, 1)', offset: 0.2 },
        { transform: 'perspective(460px) translate3d(0, -5px, 12px) rotateX(-8deg) rotateY(10deg) rotateZ(5deg) scale3d(0.93, 1.1, 1)', offset: 0.38 },
        { transform: 'perspective(460px) translate3d(0, 9px, 22px) rotateX(24deg) rotateY(0deg) rotateZ(0deg) scale3d(1.18, 0.87, 1)', offset: 0.56 },
        { transform: 'perspective(460px) translate3d(0, 5px, 14px) rotateX(14deg) rotateY(-6deg) rotateZ(-3deg) scale3d(1.08, 0.94, 1)', offset: 0.78 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg) rotateZ(0deg) scale3d(1, 1, 1)' },
      ],
    },
    particles: { pattern: 'splash', count: 20, colors: ['#86de31', '#bef264', '#409914'], shape: 'blob' },
  },
  middle: {
    // A stiff, aggressive jab: pushes toward the viewer twice, then snaps back.
    ms: 1900,
    move: {
      ms: 300,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateY(0deg) scale3d(1, 1, 1)' },
        { transform: 'perspective(460px) translate3d(0, 0, 24px) rotateY(-10deg) scale3d(1.14, 1.14, 1)', offset: 0.2 },
        { transform: 'perspective(460px) translate3d(0, 0, 6px) rotateY(8deg) scale3d(1.04, 1.04, 1)', offset: 0.4 },
        { transform: 'perspective(460px) translate3d(0, 0, 22px) rotateY(-6deg) scale3d(1.12, 1.12, 1)', offset: 0.6 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateY(0deg) scale3d(1, 1, 1)' },
      ],
    },
    particles: { pattern: 'star', count: 8, colors: ['#ff4d4d', '#ff9e9e', '#ffffff'], shape: 'dot' },
  },
  angry: {
    // Vibrates with rage, a fast shake that never settles.
    ms: 1900,
    move: {
      ms: 180,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateZ(0deg)' },
        { transform: 'perspective(460px) translate3d(-4px, 0, 8px) rotateZ(-6deg)', offset: 0.25 },
        { transform: 'perspective(460px) translate3d(4px, 0, 8px) rotateZ(6deg)', offset: 0.5 },
        { transform: 'perspective(460px) translate3d(-3px, 0, 6px) rotateZ(-4deg)', offset: 0.75 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateZ(0deg)' },
      ],
    },
    particles: { pattern: 'puff', count: 9, colors: ['#ff3b1f', '#ff7a59', '#ffb199'], shape: 'dot' },
  },
  wow: {
    // A surprised pop: jumps up toward the viewer, then settles.
    ms: 1800,
    move: {
      ms: 700,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) scale3d(0.9, 0.9, 1)' },
        { transform: 'perspective(460px) translate3d(0, -8px, 20px) rotateX(-8deg) scale3d(1.22, 1.22, 1)', offset: 0.3 },
        { transform: 'perspective(460px) translate3d(0, -2px, 10px) rotateX(-2deg) scale3d(1.05, 1.05, 1)', offset: 0.6 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) scale3d(0.9, 0.9, 1)' },
      ],
    },
    particles: { pattern: 'rise', count: 10, colors: ['#ffe14d', '#fff7b2', '#ffffff'], shape: 'dot' },
  },
  clap: {
    // Squashes and stretches like two palms meeting, over and over.
    ms: 2000,
    move: {
      ms: 240,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) scale3d(1, 1, 1)' },
        { transform: 'perspective(460px) translate3d(0, 0, 8px) rotateX(10deg) scale3d(0.86, 1.12, 1)', offset: 0.25 },
        { transform: 'perspective(460px) translate3d(0, 0, 4px) rotateX(-6deg) scale3d(1.12, 0.9, 1)', offset: 0.5 },
        { transform: 'perspective(460px) translate3d(0, 0, 8px) rotateX(6deg) scale3d(0.9, 1.1, 1)', offset: 0.75 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateX(0deg) scale3d(1, 1, 1)' },
      ],
    },
    particles: { pattern: 'star', count: 10, colors: ['#ffcc33', '#ffa41b', '#fff1a8'], shape: 'dot' },
  },
  fire: {
    // Flickers and sways upward like a flame.
    ms: 2100,
    move: {
      ms: 600,
      frames: [
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateZ(0deg) scale3d(1, 1, 1)' },
        { transform: 'perspective(460px) translate3d(-2px, -6px, 6px) rotateZ(-5deg) scale3d(1.04, 1.1, 1)', offset: 0.2 },
        { transform: 'perspective(460px) translate3d(2px, -10px, 10px) rotateZ(4deg) scale3d(0.98, 1.14, 1)', offset: 0.5 },
        { transform: 'perspective(460px) translate3d(-1px, -4px, 4px) rotateZ(-2deg) scale3d(1.02, 1.06, 1)', offset: 0.8 },
        { transform: 'perspective(460px) translate3d(0, 0, 0) rotateZ(0deg) scale3d(1, 1, 1)' },
      ],
    },
    particles: { pattern: 'rise', count: 12, colors: ['#ff6a00', '#ffb300', '#ff3d00'], shape: 'drop' },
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
