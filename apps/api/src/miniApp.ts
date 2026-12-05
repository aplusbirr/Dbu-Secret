/** Links from bot messages into the Mini App. */
export function miniAppUrl(): string {
  return process.env.MINIAPP_URL?.trim() || 'https://dbu-secret-bot.vercel.app/';
}

/** Opens the Mini App on one published confession. */
export function miniAppPostUrl(number: number | null): string {
  const base = miniAppUrl();
  if (!number) return base;
  const url = new URL(base);
  url.searchParams.set('post', String(number));
  return url.toString();
}
