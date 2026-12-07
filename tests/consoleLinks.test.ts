import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { canOpenSection, readConsoleLink, withoutConsoleLink } from '../apps/admin/src/consoleLinks';
import { RepliesSection } from '../apps/admin/src/Replies';

const BOT_SECTIONS = ['overview', 'queue', 'reports', 'history', 'replies', 'users', 'bot-admins', 'staff', 'broadcast', 'buttons', 'autopost', 'cleanup'] as const;

describe('readConsoleLink', () => {
  it('opens each section the bot links to', () => {
    for (const section of BOT_SECTIONS) {
      expect(readConsoleLink(`?section=${section}`)).toEqual({ section, usersSearch: null, writer: null });
    }
  });

  it('ignores a section the console does not have', () => {
    expect(readConsoleLink('?section=settings')).toEqual({ section: null, usersSearch: null, writer: null });
  });

  it('finds nothing in an address without a section (a review link is handled on its own)', () => {
    expect(readConsoleLink('')).toEqual({ section: null, usersSearch: null, writer: null });
    expect(readConsoleLink('?review=ckabc123')).toEqual({ section: null, usersSearch: null, writer: null });
  });

  it('searches Users for the author the alert names', () => {
    expect(readConsoleLink('?section=users&search=+123456789+').usersSearch).toBe('123456789');
  });

  it('keeps the Users search within the search box limit of 64 characters', () => {
    expect(readConsoleLink(`?section=users&search=${'9'.repeat(100)}`).usersSearch).toBe('9'.repeat(64));
  });

  it('applies a search only to the Users section', () => {
    expect(readConsoleLink('?section=queue&search=123456789').usersSearch).toBeNull();
    expect(readConsoleLink('?section=users&search=+++').usersSearch).toBeNull();
  });

  it('shows the replies of the writer the alert names', () => {
    expect(readConsoleLink('?section=replies&user=ckuser123&name=%40student').writer).toEqual({
      id: 'ckuser123',
      title: '@student',
    });
  });

  it('names a writer by their ID when the link has no name', () => {
    expect(readConsoleLink('?section=replies&user=ckuser12345').writer).toEqual({ id: 'ckuser12345', title: '#CKUSER12' });
  });

  it('keeps a long writer name short enough for the filter chip', () => {
    expect(readConsoleLink(`?section=replies&user=ckuser123&name=${'a'.repeat(200)}`).writer?.title).toBe('a'.repeat(64));
  });

  it('needs a writer ID, and applies it only to the Replies section', () => {
    expect(readConsoleLink('?section=replies&name=student').writer).toBeNull();
    expect(readConsoleLink('?section=history&user=ckuser123&name=student').writer).toBeNull();
    expect(readConsoleLink(`?section=replies&user=${'x'.repeat(65)}`).writer).toBeNull();
  });
});

describe('canOpenSection', () => {
  const everyone = ['overview', 'queue', 'reports', 'history'] as const;
  const managers = ['users', 'bot-admins', 'replies', 'broadcast', 'buttons', 'autopost', 'cleanup'] as const;

  it('lets a moderator open only the moderation pages', () => {
    for (const section of everyone) expect(canOpenSection('moderator', section)).toBe(true);
    for (const section of [...managers, 'staff' as const]) expect(canOpenSection('moderator', section)).toBe(false);
  });

  it('lets an admin open everything except staff accounts', () => {
    for (const section of [...everyone, ...managers]) expect(canOpenSection('admin', section)).toBe(true);
    expect(canOpenSection('admin', 'staff')).toBe(false);
  });

  it('lets a super admin open every page', () => {
    for (const section of BOT_SECTIONS) expect(canOpenSection('super_admin', section)).toBe(true);
  });

  it('opens nothing restricted before the profile has loaded', () => {
    expect(canOpenSection(undefined, 'queue')).toBe(true);
    expect(canOpenSection(undefined, 'users')).toBe(false);
    expect(canOpenSection(undefined, 'staff')).toBe(false);
    expect(canOpenSection(undefined, 'autopost')).toBe(false);
    expect(canOpenSection(undefined, 'cleanup')).toBe(false);
  });
});

describe('Replies page opened from an alert', () => {
  const props = { token: 't', lang: 'en' as const, onUnauthorized: () => {}, onToast: () => {}, onError: () => {} };
  const selectedTab = (html: string) => html.match(/aria-selected="true"[^>]*><span>([^<]+)<\/span>/)?.[1];

  it('starts on the writer the alert names, removed replies included', () => {
    const html = renderToStaticMarkup(
      createElement(RepliesSection, { ...props, initialWriter: { id: 'ckuser123', title: '@student' } }),
    );
    expect(html).toContain('Replies by @student');
    expect(selectedTab(html)).toBe('All');
  });

  it('shows everyone’s visible replies when opened normally', () => {
    const html = renderToStaticMarkup(createElement(RepliesSection, props));
    expect(html).not.toContain('Replies by');
    expect(selectedTab(html)).toBe('Visible');
  });
});

describe('withoutConsoleLink', () => {
  it('removes the link once it has been applied, keeping everything else', () => {
    expect(withoutConsoleLink('https://x.example/admin?section=replies&user=u1&name=a&review=r1#top')).toBe(
      'https://x.example/admin?review=r1#top',
    );
    expect(withoutConsoleLink('https://x.example/admin?section=users&search=123')).toBe('https://x.example/admin');
  });
});
