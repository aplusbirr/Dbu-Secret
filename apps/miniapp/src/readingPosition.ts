/** The parts of the scrolling comment list this needs; an HTMLElement has them. */
export interface ScrollBox {
  scrollTop: number;
  getBoundingClientRect(): { top: number };
  querySelectorAll(selector: string): ArrayLike<{ id: string; getBoundingClientRect(): { top: number; bottom: number } }>;
}

/** Comment rows carry `id="comment-<id>"` (see CommentRow). */
const ROWS = 'article[id^="comment-"]';

/**
 * Remembers where the first comment on screen sits. The returned function, called once a change is on screen,
 * scrolls by however far that comment moved, so comments arriving above don't push what someone is reading.
 * At the very top of the list it does nothing: there, new comments should come into view.
 */
export function holdReadingPosition(box: ScrollBox | null): () => void {
  if (!box || box.scrollTop <= 0) return () => {};
  const edge = box.getBoundingClientRect().top;
  const anchor = Array.from(box.querySelectorAll(ROWS)).find((row) => row.getBoundingClientRect().bottom > edge);
  if (!anchor) return () => {};
  const { id } = anchor;
  const before = anchor.getBoundingClientRect().top;
  return () => {
    const again = Array.from(box.querySelectorAll(ROWS)).find((row) => row.id === id);
    if (again) box.scrollTop += again.getBoundingClientRect().top - before;
  };
}
