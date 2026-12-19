import { describe, expect, it } from 'vitest';
import {
  categorySlugSchema,
  anonymousUsernameSchema,
  commentListQuerySchema,
  commentSchema,
  confessionContentSchema,
  editConfessionSchema,
  loginSchema,
  reactionSchema,
  reportSchema,
  slugify,
  submitConfessionSchema,
} from '../packages/validation/src/index';
import { categories } from '../apps/miniapp/src/data';

describe('confession content boundary', () => {
  it('accepts exactly ten trimmed characters', () => {
    expect(confessionContentSchema.safeParse('  1234567890  ').success).toBe(true);
  });

  it('rejects nine characters and whitespace-only input', () => {
    expect(confessionContentSchema.safeParse('123456789').success).toBe(false);
    expect(confessionContentSchema.safeParse('          ').success).toBe(false);
  });
});

describe('category contract between the Mini App and the API', () => {
  it('accepts every category the composer can send', () => {
    const rejected = categories
      .filter((category) => !categorySlugSchema.safeParse(category.slug).success)
      .map((category) => category.slug);
    expect(rejected).toEqual([]);
  });

  it('still rejects a slug that is not a category', () => {
    expect(categorySlugSchema.safeParse('not-a-category').success).toBe(false);
  });

  it('slugs display names the same way the API does', () => {
    expect(slugify('Love & Relationships')).toBe('love-relationships');
    expect(slugify('  Fun!! ')).toBe('fun');
  });
});

describe('unique username input', () => {
  it('normalizes Unicode and spacing and enforces the post-normalization limit', () => {
    expect(anonymousUsernameSchema.parse('  Amber   Falcon  ')).toBe('Amber Falcon');
    expect(anonymousUsernameSchema.parse('Ａｍｂｅｒ')).toBe('Amber');
    expect(anonymousUsernameSchema.safeParse('x'.repeat(25)).success).toBe(false);
  });
});

describe('submit payload', () => {
  const base = { content: 'A real confession for the feed.', language: 'en' as const };

  it('accepts no category and a known category', () => {
    expect(submitConfessionSchema.safeParse(base).success).toBe(true);
    expect(submitConfessionSchema.safeParse({ ...base, categorySlug: 'crush' }).success).toBe(true);
    expect(submitConfessionSchema.safeParse({ ...base, categorySlug: null }).success).toBe(true);
  });

  it('allows media-only posts and short captions only when media is attached', () => {
    expect(submitConfessionSchema.safeParse({
      language: 'en',
      upload: { id: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b', token: '0123456789abcdef' },
    }).data?.content).toBe('');
    expect(submitConfessionSchema.safeParse({
      content: 'Nice photo',
      language: 'en',
      media: { mime: 'image/png', data: 'x' },
    }).success).toBe(true);
    expect(submitConfessionSchema.safeParse({ content: '', language: 'en' }).success).toBe(false);
    expect(submitConfessionSchema.safeParse({ content: 'Too short', language: 'en' }).success).toBe(false);
  });

  it('rejects an unknown language and an unsupported media type', () => {
    expect(submitConfessionSchema.safeParse({ ...base, language: 'fr' }).success).toBe(false);
    expect(
      submitConfessionSchema.safeParse({ ...base, media: { mime: 'image/avif', data: 'x' } }).success,
    ).toBe(false);
    expect(
      submitConfessionSchema.safeParse({ ...base, media: { mime: 'image/webp', data: 'x' } }).success,
    ).toBe(true);
    expect(
      submitConfessionSchema.safeParse({ ...base, media: { mime: 'video/quicktime', data: 'x' } }).success,
    ).toBe(true);
  });
});

describe('edit confession payload', () => {
  it('requires valid bounded text and a nullable known category', () => {
    expect(editConfessionSchema.safeParse({ content: 'Updated confession text.', categorySlug: null }).success).toBe(true);
    expect(editConfessionSchema.safeParse({ content: 'Updated confession text.', categorySlug: 'crush' }).success).toBe(true);
    expect(editConfessionSchema.safeParse({ content: 'x'.repeat(10001), categorySlug: null }).success).toBe(false);
    expect(editConfessionSchema.safeParse({ content: 'Updated confession text.', categorySlug: 'unknown' }).success).toBe(false);
  });
});

describe('other input contracts', () => {
  it('accepts a comment id cursor and an ISO time, and nothing else', () => {
    expect(commentListQuerySchema.safeParse({ cursor: '22222222-2222-4222-8222-222222222222', since: '2026-12-06T09:59:30.000Z' }).success).toBe(true);
    expect(commentListQuerySchema.safeParse({ cursor: 'abc' }).success).toBe(false);
    expect(commentListQuerySchema.safeParse({ since: 'yesterday' }).success).toBe(false);
  });

  it('rejects an empty or whitespace comment', () => {
    expect(commentSchema.safeParse({ content: '   ' }).success).toBe(false);
    expect(commentSchema.safeParse({ content: 'hi' }).success).toBe(true);
    expect(commentSchema.safeParse({ content: 'x'.repeat(2001) }).success).toBe(false);
    expect(commentSchema.safeParse({ content: 'x'.repeat(2000) }).success).toBe(true);
  });

  it('accepts only the listed reaction kinds', () => {
    for (const kind of ['like', 'love', 'dislike', 'haha', 'sad', 'cry', 'vomit', 'middle', 'angry', 'wow', 'clap', 'fire']) {
      expect(reactionSchema.safeParse({ kind }).success).toBe(true);
    }
    expect(reactionSchema.safeParse({ kind: 'thumbsup' }).success).toBe(false);
  });

  it('requires an id and a known reason for a report', () => {
    const id = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
    expect(reportSchema.safeParse({ confessionId: id, reason: 'harassment' }).success).toBe(true);
    expect(reportSchema.safeParse({ confessionId: 'nope', reason: 'harassment' }).success).toBe(false);
    expect(reportSchema.safeParse({ confessionId: id, reason: 'spam' }).success).toBe(false);
  });

  it('enforces the login length bounds', () => {
    expect(loginSchema.safeParse({ username: 'ab', password: 'longenough' }).success).toBe(false);
    expect(loginSchema.safeParse({ username: 'mod', password: 'short' }).success).toBe(false);
    expect(loginSchema.safeParse({ username: 'mod', password: 'longenough' }).success).toBe(true);
  });
});
