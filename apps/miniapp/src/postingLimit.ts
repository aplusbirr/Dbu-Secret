export interface PostingLimitDetails {
  code: string | null;
  max: number | null;
  minutes: number | null;
}

/**
 * The Amharic explanation of a posting limit, built from the server's numbers.
 * English, and every other error, keep the server's own message, so this returns null for them.
 */
export function postingLimitMessage({ code, max, minutes }: PostingLimitDetails, lang: 'en' | 'am'): string | null {
  if (lang !== 'am' || max === null || minutes === null) return null;
  const hours = minutes / 60;
  const span = Number.isInteger(hours) ? `${hours} ሰዓት` : `${minutes} ደቂቃ`;
  if (code === 'too_many_posts') {
    return `በ${span} ውስጥ ${max} ምስጢሮችን አትመዋል። ጥቂት ደቂቃዎች ጠብቀው እንደገና ይሞክሩ። ረቂቅዎ እዚህ አለ።`;
  }
  if (code === 'daily_post_limit') {
    return `በ${span} ውስጥ የሚፈቀደውን ${max} ምስጢሮች አትመዋል። ቆየት ብለው እንደገና ይሞክሩ። ረቂቅዎ እዚህ አለ።`;
  }
  return null;
}
