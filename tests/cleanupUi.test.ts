import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CleanupSection, type CleanupPreview } from '../apps/admin/src/Cleanup';

const samplePreview: CleanupPreview = {
  count: 2,
  categories: [
    { slug: 'school', nameEn: 'School', nameAm: 'ትምህርት' },
  ],
  items: [
    {
      id: 'conf-1',
      confessionNumber: 42,
      status: 'published',
      content: 'First sample post',
      createdAt: '2026-12-06T10:00:00.000Z',
      category: { nameEn: 'School', nameAm: 'ትምህርት' },
    },
    {
      id: 'conf-2',
      confessionNumber: 7,
      status: 'pending',
      content: 'Second sample post',
      createdAt: '2026-12-06T09:00:00.000Z',
      category: null,
    },
  ],
};

describe('admin bulk cleanup UI', () => {
  it('renders clear steps, quick filter presets, confirmation checkbox, and an easy Delete button on every post', () => {
    const html = renderToStaticMarkup(createElement(CleanupSection, {
      token: 'token-1',
      lang: 'en',
      onUnauthorized: () => {},
      initialPreview: samplePreview,
    }));

    expect(html).toContain('Step 1');
    expect(html).toContain('Today');
    expect(html).toContain('Last 7 days');
    expect(html).toContain('This month');
    expect(html).toContain('#42');
    expect(html).toContain('#7');
    expect(html).toContain('aria-label="Delete #42"');
    expect(html).toContain('aria-label="Delete #7"');
    expect(html).toContain('Yes, delete all 2 matching posts from public view');
    expect(html).toContain('Delete all 2');
    expect(html).not.toContain('Type <code>REMOVE');
  });

  it('uses clean Amharic wording without ኑዛዜ', () => {
    const amHtml = renderToStaticMarkup(createElement(CleanupSection, {
      token: 'token-1',
      lang: 'am',
      onUnauthorized: () => {},
      initialPreview: samplePreview,
    }));

    expect(amHtml).toContain('አጥፋ');
    expect(amHtml).not.toContain('ኑዛዜ');
  });
});
