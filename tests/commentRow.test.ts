import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK } from '../apps/miniapp/src/avatar';
import { CommentRow } from '../apps/miniapp/src/components/CommentRow';

const props = {
  id: 'c-1',
  lang: 'en' as 'en' | 'am',
  name: 'Bold River',
  look: DEFAULT_LOOK,
  role: null as 'author' | 'you' | null,
  mention: null as string | null,
  text: 'Same thing happened to me in second year.',
  time: '2h',
  likes: 0,
  liked: false,
  nested: false,
  highlighted: false,
  canReply: true,
  onLike: () => {},
  onReply: () => {},
};

const render = (overrides: Partial<typeof props> = {}) =>
  renderToStaticMarkup(createElement(CommentRow, { ...props, ...overrides }));

const likeButton = (html: string) => html.match(/<button[^>]*aria-pressed="[^"]*"[^>]*>.*?<\/button>/)?.[0] ?? '';

describe('a comment row', () => {
  it('can be found by its id, for links that open one comment', () => {
    expect(render()).toContain('id="comment-c-1"');
  });

  it('shows the Author badge', () => {
    const html = render({ role: 'author', name: 'Quiet Cedar' });

    expect(html).toContain('Author');
    expect(render()).not.toContain('Author');
  });

  it('starts a reply with the name it answers', () => {
    const html = render({ nested: true, mention: '@Quiet Cedar' });

    const bubble = html.match(/<div class="cmt-bubble"[^>]*>.*?<\/div>/s)?.[0] ?? '';
    expect(bubble).toContain('@Quiet Cedar');
    expect(bubble).toContain('Same thing happened to me');
  });

  it('shows a shared like count and the liked state', () => {
    const html = render({ likes: 12, liked: true });

    expect(html).toContain('12');
    expect(likeButton(html)).toContain('aria-pressed="true"');
    expect(likeButton(html)).toContain('Liked');
    expect(likeButton(render({ likes: 12, liked: false }))).toContain('aria-pressed="false"');
  });

  it('hides the like count while nobody liked it', () => {
    expect(render({ likes: 0 })).not.toContain('cmt-like-count');
  });

  it('offers Reply', () => {
    expect(render({ canReply: true })).toMatch(/<button[^>]*>Reply<\/button>/);
    expect(render({ canReply: false })).not.toMatch(/<button[^>]*>Reply<\/button>/);
  });

  it('folds long text', () => {
    expect(render({ text: 'x'.repeat(321) })).toContain('See more');
    expect(render({ text: 'x'.repeat(320) })).not.toContain('See more');
  });

  it('marks the comment a link opened', () => {
    expect(render({ highlighted: true })).toContain('data-highlighted="true"');
  });

  it('speaks Amharic', () => {
    const html = render({ lang: 'am', likes: 1, liked: false, text: 'x'.repeat(400) });

    expect(html).toContain('ውደድ');
    expect(html).toContain('አልወደድኩም');
    expect(html).toContain('መልስ');
    expect(html).toContain('ተጨማሪ አሳይ');
    expect(render({ lang: 'am', liked: true, likes: 1 })).toContain('ተወዷል');
    expect(render({ lang: 'am', disliked: true, dislikes: 2 })).toContain('አልተወደደም');
    expect(render({ lang: 'am', role: 'author' })).toContain('ጸሐፊ');
  });

  it('shows a Dislike button with count and active state', () => {
    const html = render({ dislikes: 5, disliked: true });
    expect(html).toContain('data-disliked="true"');
    expect(html).toContain('Disliked');
    expect(html).toContain('cmt-vote-count">5<');
    expect(render({ dislikes: 0, disliked: false })).toContain('>Dislike<');
  });
});
