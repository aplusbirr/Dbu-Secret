/*
 * The reaction artwork: Google's Noto animated emoji (CC BY 4.0, see files/CREDITS.md), shipped with the app
 * so nothing is fetched from another site while people use it. The still picture is what a button shows; the
 * animation is only downloaded when it is about to be needed.
 */
import type { ReactionKind } from '../data';
import cryStill from './files/cry.svg';
import dislikeStill from './files/dislike.svg';
import hahaStill from './files/haha.svg';
import likeStill from './files/like.svg';
import loveStill from './files/love.svg';
import sadStill from './files/sad.svg';
import vomitStill from './files/vomit.svg';

interface ReactionArt {
  still: string;
  load: () => Promise<object>;
}

const data = (module: { default: object }) => module.default;

export const reactionArt: Record<ReactionKind, ReactionArt> = {
  like: { still: likeStill, load: () => import('./files/like.json').then(data) },
  love: { still: loveStill, load: () => import('./files/love.json').then(data) },
  dislike: { still: dislikeStill, load: () => import('./files/dislike.json').then(data) },
  haha: { still: hahaStill, load: () => import('./files/haha.json').then(data) },
  sad: { still: sadStill, load: () => import('./files/sad.json').then(data) },
  cry: { still: cryStill, load: () => import('./files/cry.json').then(data) },
  vomit: { still: vomitStill, load: () => import('./files/vomit.json').then(data) },
};
