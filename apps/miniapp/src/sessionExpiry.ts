/**
 * Telegram's signed launch data (`initData`) is fixed for a whole app session, and the server accepts it for 24 hours.
 * An app left open longer than that gets "unauthorized" on every send, which people saw as random reply errors.
 * These helpers tell that case apart so the app can ask the person to reopen it instead of failing silently.
 */

export const SESSION_EXPIRED_EVENT = 'dbu:session-expired';

/** The server's window is 24 h; warn a little before so a send never fails first. */
export const SESSION_WARN_AFTER_SECONDS = 23 * 60 * 60;

/** Seconds since Telegram signed `initData`, or null when it carries no usable `auth_date`. */
export function initDataAge(initData: string, nowMs: number = Date.now()): number | null {
  const raw = new URLSearchParams(initData).get('auth_date');
  const signedAt = raw ? Number(raw) : NaN;
  if (!Number.isFinite(signedAt) || signedAt <= 0) return null;
  return Math.max(0, Math.floor(nowMs / 1000 - signedAt));
}

export function isInitDataStale(initData: string, nowMs: number = Date.now()): boolean {
  const age = initDataAge(initData, nowMs);
  return age !== null && age > SESSION_WARN_AFTER_SECONDS;
}

/** Tell the app the session was refused. Safe outside a browser. */
export function announceSessionExpired(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}
