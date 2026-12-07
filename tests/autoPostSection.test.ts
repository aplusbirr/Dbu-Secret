import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AutoPostSection, autoPostLine } from '../apps/admin/src/AutoPost';

const props = { lang: 'en' as const, autoPublish: false as boolean | null, saving: false, error: null, onChange: () => {} };
const render = (overrides: Partial<typeof props> = {}) => renderToStaticMarkup(createElement(AutoPostSection, { ...props, ...overrides }));
const switchTag = (html: string) => html.match(/<button[^>]*role="switch"[^>]*>/)?.[0] ?? '';

describe('Auto-post section', () => {
  it('shows Auto-post as off with a switch to turn it on', () => {
    const html = render({ autoPublish: false });
    expect(html).toContain('role="switch"');
    expect(switchTag(html)).toContain('aria-checked="false"');
    expect(html).toContain('Every confession waits for an admin to approve it');
  });

  it('shows Auto-post as on', () => {
    const html = render({ autoPublish: true });
    expect(switchTag(html)).toContain('aria-checked="true"');
    expect(html).not.toContain('aria-checked="false"');
  });

  it('holds the switch while saving', () => {
    expect(switchTag(render({ saving: true }))).toContain('disabled');
    expect(switchTag(render({ saving: false }))).not.toContain('disabled');
  });

  it('waits for the setting before showing a switch', () => {
    expect(render({ autoPublish: null })).not.toContain('role="switch"');
  });

  it('shows why the last change did not save', () => {
    expect(render({ error: 'Could not save. Try again.' })).toContain('Could not save. Try again.');
  });

  it('renders a search box when Auto-post has loaded', () => {
    const html = render({ autoPublish: false });
    expect(html).toContain('type="search"');
  });
});

describe('autoPostLine', () => {
  it('tells the Queue what happens to new confessions', () => {
    expect(autoPostLine(false, 'en')).toBe('Auto-post is off: every confession waits here for approval.');
    expect(autoPostLine(true, 'en')).toBe('Auto-post is on: Telegram posts go live at once; browser posts wait here.');
  });

  it('has Amharic text for both states', () => {
    expect(autoPostLine(false, 'am')).not.toBe(autoPostLine(true, 'am'));
    expect(autoPostLine(false, 'am')).not.toMatch(/[A-Za-z]{4,}/);
  });
});
