import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALIAS_MAX,
  addOwnConfession,
  aliasOwned,
  aliasTaken,
  clearLocalProfile,
  readAlias,
  readComments,
  readGender,
  readOwnConfessions,
  readReaction,
  removeOwnConfession,
  validateAlias,
  updateOwnConfession,
  writeAlias,
  writeGender,
  writeReaction,
  appendComment,
} from '../apps/miniapp/src/storage';
import {
  AVATAR_THEMES,
  DEFAULT_LOOK,
  FEMALE_AVATAR_EMOJIS,
  MALE_AVATAR_EMOJIS,
  avatarHandle,
  defaultAvatarEmojiForGender,
  lookForGender,
  randomizeLook,
  readAvatarLook,
  resolveThreadPersonas,
  themeById,
  writeAvatarLook,
} from '../apps/miniapp/src/avatar';
import {
  categoryBySlug,
  categoryOf,
  emptyReactions,
  isMature,
  reactionMeta,
} from '../apps/miniapp/src/data';
import { loadMyGender, loadMyUsername, saveMyGender, saveMyUsername } from '../apps/miniapp/src/api';

afterEach(() => {
  vi.useRealTimers();
});

describe('alias validation', () => {
  it('trims and collapses spaces', () => {
    expect(validateAlias('  Quiet   Fox ')).toEqual({ value: 'Quiet Fox', error: null });
  });

  it('rejects empty input and names over the limit', () => {
    expect(validateAlias('   ')).toEqual({ value: null, error: 'empty' });
    expect(validateAlias('a'.repeat(ALIAS_MAX))).toEqual({ value: 'a'.repeat(ALIAS_MAX), error: null });
    expect(validateAlias('a'.repeat(ALIAS_MAX + 1))).toEqual({ value: null, error: 'long' });
  });

  it('reserves a claimed name case-insensitively', () => {
    writeAlias('Quiet Fox');
    expect(readAlias()).toBe('Quiet Fox');
    expect(aliasTaken('QUIET FOX')).toBe(true);
    expect(aliasTaken('quiet  fox')).toBe(true);
    expect(aliasTaken('Other Fox')).toBe(false);
    expect(aliasOwned('quiet fox')).toBe(true);
  });

  it('clears the reading profile but keeps claimed names reserved', () => {
    writeAlias('Quiet Fox');
    writeReaction('c1', 'like');
    appendComment('c1', { id: 'x', content: 'hi', createdAt: 'now' });
    clearLocalProfile();
    expect(readAlias()).toBeNull();
    expect(readReaction('c1')).toBeNull();
    expect(readComments('c1')).toEqual([]);
    expect(aliasTaken('Quiet Fox')).toBe(true);
  });
});

describe('account username sync', () => {
  it('reuses the server username across app launch and profile, then caches a rename', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const alias = init?.method === 'PUT' ? 'Amber Falcon' : 'Quiet Cedar 123456';
      return new Response(JSON.stringify({ alias }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      expect(await loadMyUsername()).toBe('Quiet Cedar 123456');
      expect(await loadMyUsername()).toBe('Quiet Cedar 123456');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      expect(await saveMyUsername('Amber Falcon')).toBe('Amber Falcon');
      expect(await loadMyUsername()).toBe('Amber Falcon');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('avatar look', () => {
  it('defaults when nothing is stored', () => {
    expect(readAvatarLook()).toEqual(DEFAULT_LOOK);
  });

  describe('persistent usernames in confession threads', () => {
    it('uses the same username-based persona for one account across different replies', () => {
      const first = resolveThreadPersonas(
        'confession-1',
        [{ id: 'comment-1', authorAlias: 'Quiet Fox 123456' }],
        'My Alias',
        DEFAULT_LOOK,
      ).get('comment-1');
      const second = resolveThreadPersonas(
        'confession-2',
        [{ id: 'comment-2', authorAlias: 'Quiet Fox 123456' }],
        'My Alias',
        DEFAULT_LOOK,
      ).get('comment-2');

      expect(second).toEqual(first);
    });
  });

  it('keeps a valid look and repairs each invalid field', () => {
    const valid = { emoji: '🦉', theme: 'dusk', pattern: 'waves', frame: 'circle' } as const;
    writeAvatarLook(valid);
    expect(readAvatarLook()).toEqual(valid);

    writeAvatarLook({ ...valid, emoji: '🍕' as never });
    expect(readAvatarLook()).toEqual({ ...valid, emoji: DEFAULT_LOOK.emoji });

    writeAvatarLook({ ...valid, theme: 'neon' as never });
    expect(readAvatarLook()).toEqual({ ...valid, theme: DEFAULT_LOOK.theme });

    writeAvatarLook({ ...valid, pattern: 'plaid' as never });
    expect(readAvatarLook()).toEqual({ ...valid, pattern: DEFAULT_LOOK.pattern });

    writeAvatarLook({ ...valid, frame: 'hexagon' as never });
    expect(readAvatarLook()).toEqual({ ...valid, frame: DEFAULT_LOOK.frame });
  });

  it('fills in pattern and frame for looks saved before those options existed', () => {
    writeAvatarLook({ emoji: '🦉', theme: 'dusk' } as never);
    expect(readAvatarLook()).toEqual({
      emoji: '🦉',
      theme: 'dusk',
      pattern: DEFAULT_LOOK.pattern,
      frame: DEFAULT_LOOK.frame,
    });
  });

  it('falls back to the first theme for an unknown id', () => {
    expect(themeById('neon' as never)).toBe(AVATAR_THEMES[0]);
  });

  it('renders a handle from the alias', () => {
    expect(avatarHandle('Quiet Fox')).toBe('@quiet.fox');
  });
});

describe('anonymous names', () => {
  it('produces the documented shape deterministically', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { generateAnonName } = await import('../apps/miniapp/src/storage');
    expect(generateAnonName()).toBe('Quiet Cedar 100');
  });

  it('never hands out a name another device has claimed', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    writeAlias('Quiet Cedar 100');
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
    const { generateAnonName } = await import('../apps/miniapp/src/storage');
    expect(generateAnonName()).toBe('Quiet Cedar 0000');
  });
});

describe('own confessions', () => {
  const entry = {
    id: 'c1',
    number: 12,
    content: 'A thing I said.',
    category: 'Crush',
    categoryAm: 'የልብ ስሜት',
    categorySlug: 'crush',
    createdAt: '2026-03-01T10:00:00.000Z',
    status: 'pending' as const,
  };

  it('prepends, dedupes by id and drops malformed storage', () => {
    addOwnConfession(entry);
    addOwnConfession({ ...entry, content: 'Edited' });
    expect(readOwnConfessions()).toEqual([{ ...entry, content: 'Edited' }]);

    localStorage.setItem('dbu-mini:my-confessions', JSON.stringify([{ id: 'x' }, entry]));
    expect(readOwnConfessions()).toEqual([entry]);
  });

  it('updates and removes only the matching locally tracked confession', () => {
    addOwnConfession(entry);
    addOwnConfession({ ...entry, id: 'c2', content: 'Another thing I said.' });

    updateOwnConfession('c1', { content: 'Updated text.' });
    expect(readOwnConfessions().find((item) => item.id === 'c1')?.content).toBe('Updated text.');

    removeOwnConfession('c1');
    expect(readOwnConfessions().map((item) => item.id)).toEqual(['c2']);
  });
});

describe('feed helpers', () => {
  it('marks only the mature category as mature', () => {
    expect(isMature({ category: 'Love & Sex · 18+', categoryAm: '', mature: false })).toBe(true);
    expect(isMature({ category: 'Crush', categoryAm: '', mature: true })).toBe(true);
    expect(isMature({ category: 'Crush', categoryAm: '', mature: false })).toBe(false);
  });

  it('falls back to Other for an unknown category', () => {
    expect(categoryBySlug('crush')?.en).toBe('Crush');
    expect(categoryOf({ category: 'Unknown', categoryAm: 'Unknown' })?.slug).toBe('other');
  });

  it('zeroes all seven reaction kinds', () => {
    expect(emptyReactions()).toEqual({ like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0, middle: 0, angry: 0, wow: 0, clap: 0, fire: 0 });
    expect(reactionMeta.map((meta) => meta.kind)).toEqual(['like', 'love', 'dislike', 'haha', 'sad', 'cry', 'vomit', 'middle', 'angry', 'wow', 'clap', 'fire']);
  });
});

describe('profile gender setting', () => {
  it('stores, clears, and switches default student avatars cleanly', () => {
    expect(readGender()).toBeNull();
    writeGender('female');
    expect(readGender()).toBe('female');

    const adjustedFemale = lookForGender(DEFAULT_LOOK, 'female');
    expect(adjustedFemale.emoji).toBe(defaultAvatarEmojiForGender('female'));

    const adjustedMale = lookForGender(adjustedFemale, 'male');
    expect(adjustedMale.emoji).toBe(defaultAvatarEmojiForGender('male'));

    // Keeps custom heritage/animal avatars intact when switching gender.
    const fox = { ...DEFAULT_LOOK, emoji: '🦊' };
    // DEFAULT_LOOK uses 🦊 so switch to another custom character:
    const cross = { ...DEFAULT_LOOK, emoji: '✝️' };
    expect(lookForGender(cross, 'female').emoji).toBe('✝️');

    const maleShuffled = randomizeLook(undefined, 'male');
    expect(FEMALE_AVATAR_EMOJIS.includes(maleShuffled.emoji as never)).toBe(false);
    const femaleShuffled = randomizeLook(undefined, 'female');
    expect(MALE_AVATAR_EMOJIS.includes(femaleShuffled.emoji as never)).toBe(false);
    expect(fox.emoji).toBe('🦊');

    clearLocalProfile();
    expect(readGender()).toBeNull();
  });

  it('loads and saves gender via the profile API client', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const parsed = JSON.parse(String(init.body ?? '{}')) as { gender?: string | null };
        return new Response(JSON.stringify({ gender: parsed.gender ?? null }), { status: 200 });
      }
      return new Response(JSON.stringify({ gender: 'male' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      expect(await loadMyGender()).toEqual({ gender: 'male', nextChangeAt: null });
      expect(await saveMyGender('female')).toEqual({ gender: 'female', nextChangeAt: null });
      expect(await saveMyGender(null)).toEqual({ gender: null, nextChangeAt: null });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
