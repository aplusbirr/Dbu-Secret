import type { Confession } from './data';

/** The answer to looking up a linked confession by its number: the confession, or null when it is gone. */
export interface LinkLookup {
  number: number;
  post: Confession | null;
}

/** What a link to a confession should do now: open it, wait for its lookup, or give up. */
export type LinkFocus = { kind: 'open'; post: Confession } | { kind: 'wait' } | { kind: 'missing' };

/** The feed with the linked confession first, when the loaded pages don't hold it (an older post's "View reply"). */
export function withLinkedPost(items: Confession[], linked: Confession | null): Confession[] {
  if (!linked || items.some((item) => item.id === linked.id)) return items;
  return [linked, ...items];
}

/** A loaded confession opens at once; any other waits for the lookup of `number`, then opens or gives up. */
export function linkFocus(items: Confession[], number: number, lookup: LinkLookup | null): LinkFocus {
  const loaded = items.find((item) => item.number === number);
  if (loaded) return { kind: 'open', post: loaded };
  if (!lookup || lookup.number !== number) return { kind: 'wait' };
  return lookup.post ? { kind: 'open', post: lookup.post } : { kind: 'missing' };
}
