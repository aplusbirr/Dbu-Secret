const COMMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The comment a link opens: the bot's **View reply** button links to `?post=<n>&comment=<id>`, which opens
 * that post's comments scrolled to the reply. Anything that isn't a comment id is ignored.
 */
export function readCommentLink(search: string): string | null {
  const raw = new URLSearchParams(search).get('comment')?.trim();
  return raw && COMMENT_ID.test(raw) ? raw : null;
}
