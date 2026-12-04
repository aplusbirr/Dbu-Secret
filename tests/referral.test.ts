import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROGRAM,
  applyInvite,
  claimReward,
  confirmFriend,
  normaliseCode,
  pointsFor,
  readProgram,
  readReferral,
  recordShare,
  tierFor,
  writeProgram,
} from '../apps/miniapp/src/referral';

afterEach(() => {
  vi.useRealTimers();
});

describe('codes', () => {
  it('normalises pasted codes', () => {
    expect(normaliseCode('dbu abcd2')).toBe('DBU-ABCD2');
    expect(normaliseCode('abcd2')).toBe('DBU-ABCD2');
    expect(normaliseCode('DBU-ABCD2')).toBe('DBU-ABCD2');
  });

  it('rejects incomplete or overlong codes', () => {
    expect(normaliseCode('')).toBeNull();
    expect(normaliseCode('DBU-ABC')).toBeNull();
    expect(normaliseCode('DBU-ABCD23')).toBeNull();
    expect(normaliseCode('-------')).toBeNull();
  });

  it('creates and persists a code on first read', () => {
    const first = readReferral();
    expect(first.code).toMatch(/^DBU-[A-Z0-9]{5}$/);
    expect(readReferral().code).toBe(first.code);
  });
});

describe('program settings', () => {
  it('falls back to the defaults', () => {
    expect(readProgram()).toEqual(DEFAULT_PROGRAM);
  });

  it('clamps out-of-range values and keeps the switch', () => {
    const program = writeProgram({
      enabled: false,
      pointsPerReferral: 5000,
      joinBonus: -4,
      sharePoints: 1000,
      rewardAt: 0,
      rewardEn: '   ',
    });
    expect(program.enabled).toBe(false);
    expect(program.pointsPerReferral).toBe(1000);
    expect(program.joinBonus).toBe(0);
    expect(program.sharePoints).toBe(100);
    expect(program.rewardAt).toBe(1);
    expect(program.rewardEn).toBe(DEFAULT_PROGRAM.rewardEn);
  });
});

describe('points and tiers', () => {
  it('adds join bonus, shares and confirmed friends', () => {
    expect(
      pointsFor({ shares: 3, confirmed: ['DBU-AAAAA', 'DBU-BBBBB'], via: 'DBU-CCCCC' }, DEFAULT_PROGRAM),
    ).toBe(10 + 6 + 100);
  });

  it('walks the tier boundaries', () => {
    expect(tierFor(0)).toEqual({ current: expect.objectContaining({ at: 0 }), next: expect.objectContaining({ at: 1 }) });
    expect(tierFor(1).current.at).toBe(1);
    expect(tierFor(2).current.at).toBe(1);
    expect(tierFor(3).current.at).toBe(3);
    expect(tierFor(5).current.at).toBe(3);
    expect(tierFor(6)).toEqual({ current: expect.objectContaining({ at: 6 }), next: null });
  });
});

describe('confirming friends', () => {
  it('rejects invalid, own and duplicate codes', () => {
    const own = readReferral().code;
    expect(confirmFriend('nope')).toEqual({ ok: false, reason: 'invalid' });
    expect(confirmFriend(own)).toEqual({ ok: false, reason: 'own' });
    expect(confirmFriend('DBU-AAAAA').ok).toBe(true);
    expect(confirmFriend('dbu aaaaa')).toEqual({ ok: false, reason: 'already' });
  });

  it('awards the configured points once per friend', () => {
    const first = confirmFriend('DBU-AAAAA');
    expect(first.ok && first.points).toBe(DEFAULT_PROGRAM.pointsPerReferral);
    const second = confirmFriend('DBU-BBBBB');
    expect(second.ok && second.state.points).toBe(DEFAULT_PROGRAM.pointsPerReferral * 2);
  });
});

describe('claiming the reward', () => {
  it('stays locked below the threshold', () => {
    confirmFriend('DBU-AAAAA');
    confirmFriend('DBU-BBBBB');
    expect(claimReward(DEFAULT_PROGRAM).claimedAt).toBeNull();
  });

  it('claims once at the threshold and keeps the timestamp', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
    confirmFriend('DBU-AAAAA');
    confirmFriend('DBU-BBBBB');
    confirmFriend('DBU-CCCCC');
    const claimed = claimReward(DEFAULT_PROGRAM);
    expect(claimed.claimedAt).toBe('2026-03-01T10:00:00.000Z');
    vi.setSystemTime(new Date('2026-03-02T10:00:00.000Z'));
    expect(claimReward(DEFAULT_PROGRAM).claimedAt).toBe('2026-03-01T10:00:00.000Z');
  });
});

describe('invites and shares', () => {
  it('records the inviting code once', () => {
    const result = applyInvite('dbu-abcde');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.via).toBe('DBU-ABCDE');
      expect(result.state.invitedAt).not.toBeNull();
    }
    expect(applyInvite('DBU-ABCDE')).toEqual({ ok: false, reason: 'already' });
  });

  it('refuses your own code', () => {
    const own = readReferral().code;
    expect(applyInvite(own)).toEqual({ ok: false, reason: 'own' });
  });

  it('counts each share', () => {
    expect(recordShare().shares).toBe(1);
    expect(recordShare().shares).toBe(2);
    expect(readReferral().shares).toBe(2);
  });

  it('recomputes points from stored state', () => {
    localStorage.setItem(
      'dbu-mini:referral',
      JSON.stringify({
        code: 'DBU-ZZZZZ',
        shares: 2,
        confirmed: ['DBU-AAAAA', 'DBU-BBBBB', 'DBU-CCCCC'],
        via: 'DBU-DDDDD',
        invitedAt: '2026-01-01T00:00:00.000Z',
        claimedAt: null,
      }),
    );
    expect(readReferral().points).toBe(10 + 4 + 150);
  });

  it('starts fresh after corrupt storage', () => {
    localStorage.setItem('dbu-mini:referral', '{not json');
    const state = readReferral();
    expect(state.code).toMatch(/^DBU-[A-Z0-9]{5}$/);
    expect(state.points).toBe(0);
  });
});
