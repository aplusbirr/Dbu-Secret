/**
 * Links into the console from the bot. A new-confession alert and the bot's staff console open a page
 * with `?section=<page>`, and the alert's author buttons add `search` (Users) or `user` and `name` (Replies).
 */
export const CONSOLE_SECTIONS = ['overview', 'queue', 'reports', 'history', 'replies', 'users', 'bot-admins', 'staff', 'broadcast', 'buttons', 'autopost', 'cleanup'] as const;

export type ConsoleSection = (typeof CONSOLE_SECTIONS)[number];

export interface ConsoleLink {
  section: ConsoleSection | null;
  /** Put in the Users search box. */
  usersSearch: string | null;
  /** Whose replies the Replies page shows. */
  writer: { id: string; title: string } | null;
}

/* The Users search box takes 64 characters; a longer writer name would crowd the filter chip. */
const SEARCH_LIMIT = 64;
const TITLE_LIMIT = 64;
const ID_LIMIT = 64;
const LINK_PARAMS = ['section', 'search', 'user', 'name'];

function isSection(value: string | null): value is ConsoleSection {
  return value !== null && (CONSOLE_SECTIONS as readonly string[]).includes(value);
}

export function readConsoleLink(search: string): ConsoleLink {
  const params = new URLSearchParams(search);
  const name = params.get('section');
  const section = isSection(name) ? name : null;

  const query = params.get('search')?.trim().slice(0, SEARCH_LIMIT) ?? '';
  const usersSearch = section === 'users' && query ? query : null;

  const userId = params.get('user')?.trim() ?? '';
  const title = params.get('name')?.trim().slice(0, TITLE_LIMIT) || `#${userId.slice(0, 8).toUpperCase()}`;
  const writer = section === 'replies' && userId && userId.length <= ID_LIMIT ? { id: userId, title } : null;

  return { section, usersSearch, writer };
}

/**
 * Who may open each page: moderators review, admins also manage people and the bot (Auto-post included:
 * it decides whether confessions skip the Queue), super admins also manage staff.
 */
export function canOpenSection(role: string | undefined, section: ConsoleSection): boolean {
  const manageStaff = role === 'super_admin';
  const manageUsers = role === 'admin' || manageStaff;
  if (section === 'staff') return manageStaff;
  if (section === 'users' || section === 'bot-admins' || section === 'replies' || section === 'broadcast' || section === 'buttons' || section === 'autopost' || section === 'cleanup') {
    return manageUsers;
  }
  return true;
}

/** The address without the link, so reloading the page doesn't open it again. */
export function withoutConsoleLink(href: string): string {
  const url = new URL(href);
  for (const key of LINK_PARAMS) url.searchParams.delete(key);
  return url.toString();
}
