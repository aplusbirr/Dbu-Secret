import { describe, expect, it } from 'vitest';
import { initDataAge, isInitDataStale } from '../apps/miniapp/src/sessionExpiry';

const at = (authDate: number) => `query_id=x&auth_date=${authDate}&hash=h`;

describe('session expiry', () => {
  const now = 1_800_000_000_000;
  it('reads the age from auth_date', () => {
    expect(initDataAge(at(now / 1000 - 100), now)).toBe(100);
  });
  it('is null without a usable auth_date', () => {
    expect(initDataAge('hash=h', now)).toBeNull();
    expect(initDataAge('auth_date=abc', now)).toBeNull();
  });
  it('is stale only past 23 hours', () => {
    expect(isInitDataStale(at(now / 1000 - 22 * 3600), now)).toBe(false);
    expect(isInitDataStale(at(now / 1000 - 24 * 3600), now)).toBe(true);
    expect(isInitDataStale('hash=h', now)).toBe(false);
  });
});
