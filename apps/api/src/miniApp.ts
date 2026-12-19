/** Links from bot messages into the Mini App. */
export function miniAppUrl(): string {
  const base = process.env.MINIAPP_URL?.trim() || 'https://dbu-secret-bot.vercel.app/';
  try {
    const url = new URL(base);
    if (url.hostname === 'dbu-secret-bot.vercel.app' && !url.searchParams.has('v')) url.searchParams.set('v', '2628ace');
    return url.toString();
  } catch {
    return base;
  }
}

/** Opens the Mini App on one published confession. */
export function miniAppPostUrl(number: number | null): string {
  const base = miniAppUrl();
  if (!number) return base;
  const url = new URL(base);
  url.searchParams.set('post', String(number));
  return url.toString();
}

/** Opens the Mini App on one confession with its comments open, scrolled to one comment. */
export function miniAppCommentUrl(number: number | null, commentId: string): string {
  if (!number) return miniAppUrl();
  const url = new URL(miniAppPostUrl(number));
  url.searchParams.set('comment', commentId);
  return url.toString();
}
