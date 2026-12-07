import { readJson, writeJson } from './storage';

export type AvatarThemeId =
  | 'moss'
  | 'ember'
  | 'dusk'
  | 'sky'
  | 'rose'
  | 'gold'
  | 'violet'
  | 'ocean'
  | 'crimson'
  | 'mint'
  | 'indigo'
  | 'terracotta'
  | 'obsidian'
  | 'aurora';

export type AvatarPatternId = 'glow' | 'rings' | 'grid' | 'waves' | 'rays' | 'stars';

export type AvatarFrameId = 'squircle' | 'circle' | 'ring' | 'prism';

export type AvatarCategory = 'people' | 'heritage' | 'wild' | 'celestial' | 'campus' | 'nature';

export interface AvatarCharacter {
  emoji: string;
  label: string;
  am: string;
  category: AvatarCategory;
  gender?: 'male' | 'female';
}

export interface AvatarLook {
  emoji: string;
  theme: AvatarThemeId;
  pattern: AvatarPatternId;
  frame: AvatarFrameId;
}

export interface AvatarTheme {
  id: AvatarThemeId;
  en: string;
  am: string;
  a: string;
  b: string;
  c: string;
}

export interface AvatarPattern {
  id: AvatarPatternId;
  en: string;
  am: string;
}

export interface AvatarFrame {
  id: AvatarFrameId;
  en: string;
  am: string;
}

export const AVATAR_THEMES: AvatarTheme[] = [
  { id: 'moss', en: 'Moss', am: 'ሙስ', a: '#255c42', b: '#5fa883', c: '#a6dec0' },
  { id: 'ember', en: 'Ember', am: 'እምበር', a: '#a83d1b', b: '#df723c', c: '#f8ba89' },
  { id: 'dusk', en: 'Dusk', am: 'ዱስክ', a: '#3d417a', b: '#6d73b8', c: '#b3b8ee' },
  { id: 'sky', en: 'Sky', am: 'ሰማይ', a: '#1f5a92', b: '#4b92cf', c: '#9cd0f5' },
  { id: 'rose', en: 'Rose', am: 'ሮዝ', a: '#982c56', b: '#d45a85', c: '#f5adc6' },
  { id: 'gold', en: 'Gold', am: 'ወርቅ', a: '#8c5d10', b: '#ca932c', c: '#f0d082' },
  { id: 'violet', en: 'Violet', am: 'ቫዮሌት', a: '#57368c', b: '#8762c4', c: '#c7aff2' },
  { id: 'ocean', en: 'Ocean', am: 'ውቅያኖስ', a: '#10555d', b: '#2b919a', c: '#86d6db' },
  { id: 'crimson', en: 'Crimson', am: 'ቀይ', a: '#8c1d2c', b: '#c94356', c: '#f39ca6' },
  { id: 'mint', en: 'Mint', am: 'ሚንት', a: '#166b5b', b: '#35ae96', c: '#93e5d2' },
  { id: 'indigo', en: 'Indigo', am: 'ኢንዲጎ', a: '#263473', b: '#495fb3', c: '#9cb0f2' },
  { id: 'terracotta', en: 'Clay', am: 'ሸክላ', a: '#8a432b', b: '#bf6e4e', c: '#ebae94' },
  { id: 'obsidian', en: 'Slate', am: 'ጥቁር', a: '#222630', b: '#434b5c', c: '#8894ad' },
  { id: 'aurora', en: 'Aurora', am: 'አውሮራ', a: '#1d5e66', b: '#528d82', c: '#b3a3e8' },
];

export const AVATAR_PATTERNS: AvatarPattern[] = [
  { id: 'glow', en: 'Glow', am: 'ብርሃን' },
  { id: 'rings', en: 'Orbit', am: 'ቀለበት' },
  { id: 'grid', en: 'Dots', am: 'ነጥቦች' },
  { id: 'waves', en: 'Waves', am: 'ሞገድ' },
  { id: 'rays', en: 'Rays', am: 'ጨረር' },
  { id: 'stars', en: 'Stars', am: 'ከዋክብት' },
];

export const AVATAR_FRAMES: AvatarFrame[] = [
  { id: 'squircle', en: 'Soft Box', am: 'ለስላሳ' },
  { id: 'circle', en: 'Circle', am: 'ክብ' },
  { id: 'ring', en: 'Halo Ring', am: 'ቀለበት' },
  { id: 'prism', en: 'Prism', am: 'ፕሪዝም' },
];

export const AVATAR_CHARACTERS: AvatarCharacter[] = [
  // Students & Moods (10)
  { emoji: '👩🏽', label: 'Girl', am: 'ሴት', category: 'people', gender: 'female' },
  { emoji: '👩🏾', label: 'Braids', am: 'ሹሩባ', category: 'people', gender: 'female' },
  { emoji: '👩🏽‍🎓', label: 'Campus Girl', am: 'ተማሪ ሴት', category: 'people', gender: 'female' },
  { emoji: '👨🏽', label: 'Boy', am: 'ወንድ', category: 'people', gender: 'male' },
  { emoji: '👨🏾', label: 'Cool Guy', am: 'ወጣት', category: 'people', gender: 'male' },
  { emoji: '👨🏽‍🎓', label: 'Campus Boy', am: 'ተማሪ ወንድ', category: 'people', gender: 'male' },
  { emoji: '😈', label: 'Devil', am: 'ተንኮለኛ', category: 'people' },
  { emoji: '😇', label: 'Angel', am: 'ንጹሕ', category: 'people' },
  { emoji: '🥷', label: 'Stealth', am: 'ድብቅ', category: 'people' },
  { emoji: '👻', label: 'Ghost', am: 'መንፈስ', category: 'people' },
  // Ethiopian & Orthodox Heritage (6)
  { emoji: '✝️', label: 'Meskel Cross', am: 'መስቀል', category: 'heritage' },
  { emoji: '⛪', label: 'Church', am: 'ቤተ ክርስቲያን', category: 'heritage' },
  { emoji: '🫖', label: 'Jebena', am: 'ጀበና', category: 'heritage' },
  { emoji: '🥁', label: 'Kebero', am: 'ከበሮ', category: 'heritage' },
  { emoji: '📜', label: 'Brana', am: 'ብራና', category: 'heritage' },
  { emoji: '👑', label: 'Crown', am: 'ዘውድ', category: 'heritage' },
  // Wild (16)
  { emoji: '🦊', label: 'Fox', am: 'ቀበሮ', category: 'wild' },
  { emoji: '🦉', label: 'Owl', am: 'ጉጉት', category: 'wild' },
  { emoji: '🐺', label: 'Wolf', am: 'ተኩላ', category: 'wild' },
  { emoji: '🦁', label: 'Lion', am: 'አንበሳ', category: 'wild' },
  { emoji: '🐯', label: 'Tiger', am: 'ነብር', category: 'wild' },
  { emoji: '🐼', label: 'Panda', am: 'ፓንዳ', category: 'wild' },
  { emoji: '🐨', label: 'Koala', am: 'ኮአላ', category: 'wild' },
  { emoji: '🦋', label: 'Butterfly', am: 'ቢራቢሮ', category: 'wild' },
  { emoji: '🐧', label: 'Penguin', am: 'ፔንግዊን', category: 'wild' },
  { emoji: '🐙', label: 'Octopus', am: 'ኦክቶፐስ', category: 'wild' },
  { emoji: '🦄', label: 'Unicorn', am: 'ዩኒኮርን', category: 'wild' },
  { emoji: '🐝', label: 'Bee', am: 'ንብ', category: 'wild' },
  { emoji: '🦅', label: 'Falcon', am: 'ንስር', category: 'wild' },
  { emoji: '🦚', label: 'Peacock', am: 'ጣዎስ', category: 'wild' },
  { emoji: '🐬', label: 'Dolphin', am: 'ዶልፊን', category: 'wild' },
  { emoji: '🦌', label: 'Stag', am: 'አጋዘን', category: 'wild' },
  // Celestial (10)
  { emoji: '🌙', label: 'Moon', am: 'ጨረቃ', category: 'celestial' },
  { emoji: '⭐', label: 'Star', am: 'ኮከብ', category: 'celestial' },
  { emoji: '💫', label: 'Comet', am: 'ጅራታም ኮከብ', category: 'celestial' },
  { emoji: '🔥', label: 'Ember', am: 'እሳት', category: 'celestial' },
  { emoji: '🌊', label: 'Wave', am: 'ማዕበል', category: 'celestial' },
  { emoji: '⚡', label: 'Spark', am: 'መብረቅ', category: 'celestial' },
  { emoji: '☀️', label: 'Sun', am: 'ፀሐይ', category: 'celestial' },
  { emoji: '🪐', label: 'Saturn', am: 'ሳተርን', category: 'celestial' },
  { emoji: '☄️', label: 'Meteor', am: 'ሚቲዎር', category: 'celestial' },
  { emoji: '🌈', label: 'Prism', am: 'ቀስተ ደመና', category: 'celestial' },
  // Campus & Creative (10)
  { emoji: '☕', label: 'Buna', am: 'ቡና', category: 'campus' },
  { emoji: '🎧', label: 'Beats', am: 'ሙዚቃ', category: 'campus' },
  { emoji: '📚', label: 'Scholar', am: 'መጻሕፍት', category: 'campus' },
  { emoji: '🎮', label: 'Gamer', am: 'ጨዋታ', category: 'campus' },
  { emoji: '🎨', label: 'Palette', am: 'ሥነ ጥበብ', category: 'campus' },
  { emoji: '🎭', label: 'Mask', am: 'ጭምብል', category: 'campus' },
  { emoji: '🎸', label: 'Strings', am: 'ጊታር', category: 'campus' },
  { emoji: '🧭', label: 'Compass', am: 'ኮምፓስ', category: 'campus' },
  { emoji: '🕯️', label: 'Lantern', am: 'ፋኖስ', category: 'campus' },
  { emoji: '📷', label: 'Lens', am: 'ካሜራ', category: 'campus' },
  // Nature & Heart (6)
  { emoji: '🌿', label: 'Cedar', am: 'ቅጠል', category: 'nature' },
  { emoji: '🌹', label: 'Rose', am: 'ጽጌረዳ', category: 'nature' },
  { emoji: '🌸', label: 'Blossom', am: 'አበባ', category: 'nature' },
  { emoji: '🍀', label: 'Clover', am: 'ዕድል', category: 'nature' },
  { emoji: '🌻', label: 'Sunflower', am: 'የፀሐይ አበባ', category: 'nature' },
  { emoji: '💖', label: 'Heart', am: 'ልብ', category: 'nature' },
];

export const AVATAR_EMOJIS = AVATAR_CHARACTERS.map((c) => c.emoji);

export const DEFAULT_LOOK: AvatarLook = {
  emoji: '🦊',
  theme: 'moss',
  pattern: 'glow',
  frame: 'squircle',
};

export function themeById(id: AvatarThemeId): AvatarTheme {
  return AVATAR_THEMES.find((theme) => theme.id === id) ?? AVATAR_THEMES[0]!;
}

export function patternById(id: AvatarPatternId): AvatarPattern {
  return AVATAR_PATTERNS.find((pattern) => pattern.id === id) ?? AVATAR_PATTERNS[0]!;
}

export function frameById(id: AvatarFrameId): AvatarFrame {
  return AVATAR_FRAMES.find((frame) => frame.id === id) ?? AVATAR_FRAMES[0]!;
}

export function characterByEmoji(emoji: string): AvatarCharacter {
  return AVATAR_CHARACTERS.find((item) => item.emoji === emoji) ?? AVATAR_CHARACTERS[0]!;
}

function isThemeId(value: unknown): value is AvatarThemeId {
  return AVATAR_THEMES.some((theme) => theme.id === value);
}

function isPatternId(value: unknown): value is AvatarPatternId {
  return AVATAR_PATTERNS.some((pattern) => pattern.id === value);
}

function isFrameId(value: unknown): value is AvatarFrameId {
  return AVATAR_FRAMES.some((frame) => frame.id === value);
}

/** Deterministic FNV-1a 32-bit hash for stable per-user seeds. */
export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function lookFromSeed(seed: string): AvatarLook {
  const h = hashSeed(seed);
  const h2 = hashSeed(`${seed}:style`);
  const emoji = AVATAR_EMOJIS[h % AVATAR_EMOJIS.length] ?? DEFAULT_LOOK.emoji;
  const theme = AVATAR_THEMES[(h >>> 6) % AVATAR_THEMES.length]?.id ?? DEFAULT_LOOK.theme;
  const pattern = AVATAR_PATTERNS[h2 % AVATAR_PATTERNS.length]?.id ?? DEFAULT_LOOK.pattern;
  const frame = AVATAR_FRAMES[(h2 >>> 4) % AVATAR_FRAMES.length]?.id ?? DEFAULT_LOOK.frame;
  return { emoji, theme, pattern, frame };
}

export const MALE_AVATAR_EMOJIS = ['👨🏽', '👨🏾', '👨🏽‍🎓'] as const;
export const FEMALE_AVATAR_EMOJIS = ['👩🏽', '👩🏾', '👩🏽‍🎓'] as const;

export function defaultAvatarEmojiForGender(gender: 'male' | 'female'): string {
  return gender === 'female' ? '👩🏽‍🎓' : '👨🏽‍🎓';
}

export function lookForGender(current: AvatarLook, gender: 'male' | 'female'): AvatarLook {
  const opposite: readonly string[] = gender === 'female' ? MALE_AVATAR_EMOJIS : FEMALE_AVATAR_EMOJIS;
  if (opposite.includes(current.emoji) || current.emoji === DEFAULT_LOOK.emoji) {
    return { ...current, emoji: defaultAvatarEmojiForGender(gender) };
  }
  return current;
}

export function randomizeLook(exclude?: AvatarLook, gender?: 'male' | 'female' | null): AvatarLook {
  const excluded: readonly string[] = gender === 'male'
    ? FEMALE_AVATAR_EMOJIS
    : gender === 'female'
      ? MALE_AVATAR_EMOJIS
      : [];
  const pool = excluded.length > 0 ? AVATAR_EMOJIS.filter((emoji) => !excluded.includes(emoji)) : AVATAR_EMOJIS;
  for (let i = 0; i < 6; i += 1) {
    const emoji = pool[Math.floor(Math.random() * pool.length)] ?? DEFAULT_LOOK.emoji;
    const theme = AVATAR_THEMES[Math.floor(Math.random() * AVATAR_THEMES.length)]?.id ?? DEFAULT_LOOK.theme;
    const pattern = AVATAR_PATTERNS[Math.floor(Math.random() * AVATAR_PATTERNS.length)]?.id ?? DEFAULT_LOOK.pattern;
    const frame = AVATAR_FRAMES[Math.floor(Math.random() * AVATAR_FRAMES.length)]?.id ?? DEFAULT_LOOK.frame;
    if (!exclude || emoji !== exclude.emoji || theme !== exclude.theme || pattern !== exclude.pattern) {
      return { emoji, theme, pattern, frame };
    }
  }
  return DEFAULT_LOOK;
}

const AVATAR_EVENT = 'dbu-avatar-change';

export function readAvatarLook(): AvatarLook {
  const raw = readJson<Partial<AvatarLook> | null>('avatar-look', null);
  if (!raw || typeof raw !== 'object') return DEFAULT_LOOK;
  const emoji = typeof raw.emoji === 'string' && AVATAR_EMOJIS.includes(raw.emoji) ? raw.emoji : DEFAULT_LOOK.emoji;
  const theme = isThemeId(raw.theme) ? raw.theme : DEFAULT_LOOK.theme;
  const pattern = isPatternId(raw.pattern) ? raw.pattern : DEFAULT_LOOK.pattern;
  const frame = isFrameId(raw.frame) ? raw.frame : DEFAULT_LOOK.frame;
  return { emoji, theme, pattern, frame };
}

export function ensureAvatarLook(seed: string): AvatarLook {
  const raw = readJson<Partial<AvatarLook> | null>('avatar-look', null);
  if (raw && typeof raw === 'object' && typeof raw.emoji === 'string' && AVATAR_EMOJIS.includes(raw.emoji)) {
    return readAvatarLook();
  }
  const initial = lookFromSeed(seed);
  writeAvatarLook(initial);
  return initial;
}

export function writeAvatarLook(look: AvatarLook): void {
  writeJson('avatar-look', look);
  window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: look }));
}

export function subscribeAvatarLook(onChange: (look: AvatarLook) => void): () => void {
  const handler = () => onChange(readAvatarLook());
  window.addEventListener(AVATAR_EVENT, handler);
  return () => window.removeEventListener(AVATAR_EVENT, handler);
}

export function avatarHandle(name: string): string {
  return `@${name.toLowerCase().replace(/\s+/g, '.')}`;
}

/* ---------- Unique per-participant persona engine ---------- */

const PERSONA_ADJECTIVES = [
  'Amber', 'Quiet', 'Velvet', 'Cobalt', 'Golden', 'Misty', 'Cedar', 'Silver',
  'Warm', 'Silent', 'Bright', 'Steady', 'Gentle', 'Solar', 'Hidden', 'Northern',
  'Calm', 'Clever', 'Dusk', 'Lucky', 'Patient', 'Crisp', 'Wandering', 'Lunar',
];

const PERSONA_NOUNS = [
  'Falcon', 'Owl', 'River', 'Lantern', 'Fox', 'Sparrow', 'Comet', 'Breeze',
  'Willow', 'Wolf', 'Harbor', 'Maple', 'Acacia', 'Wren', 'Horizon', 'Cloud',
  'Stag', 'Dolphin', 'Ember', 'Meadow', 'Stone', 'Star', 'Raven', 'Lotus',
];

export interface UserPersona {
  name: string;
  look: AvatarLook;
}

/** Deterministic unique name + distinct avatar for any seed (confession ID, author, or user). */
export function personaForSeed(seed: string, takenNames?: Set<string>, takenCombos?: Set<string>): UserPersona {
  const baseH = hashSeed(seed);
  for (let offset = 0; offset < 64; offset += 1) {
    const h = hashSeed(`${seed}#${offset}`);
    const adj = PERSONA_ADJECTIVES[(h + offset * 7) % PERSONA_ADJECTIVES.length] ?? 'Quiet';
    const noun = PERSONA_NOUNS[((h >>> 5) + offset * 11) % PERSONA_NOUNS.length] ?? 'Falcon';
    const suffix = offset >= 24 ? ` ${10 + ((baseH + offset) % 89)}` : '';
    const name = `${adj} ${noun}${suffix}`;
    const emoji = AVATAR_EMOJIS[(h + offset * 5) % AVATAR_EMOJIS.length] ?? '🦊';
    const theme = AVATAR_THEMES[((h >>> 7) + offset * 3) % AVATAR_THEMES.length]?.id ?? 'moss';
    const pattern = AVATAR_PATTERNS[((h >>> 12) + offset) % AVATAR_PATTERNS.length]?.id ?? 'glow';
    const frame = AVATAR_FRAMES[((h >>> 16) + offset) % AVATAR_FRAMES.length]?.id ?? 'squircle';
    const combo = `${emoji}|${theme}`;

    const nameOk = !takenNames || !takenNames.has(name.toLowerCase());
    const comboOk = !takenCombos || !takenCombos.has(combo);
    if (nameOk && comboOk) {
      takenNames?.add(name.toLowerCase());
      takenCombos?.add(combo);
      return { name, look: { emoji, theme, pattern, frame } };
    }
  }
  const fallback = lookFromSeed(seed);
  return { name: `Student ${(baseH % 899) + 100}`, look: fallback };
}

export function confessionAuthorPersona(confessionId: string): UserPersona {
  return personaForSeed(`post:${confessionId}`);
}

/** Assigns collision-free names and distinct avatars to every participant in a confession thread. */
export function resolveThreadPersonas(
  confessionId: string,
  items: ReadonlyArray<{ id: string; mine?: boolean; asConfessor?: boolean; authorAlias?: string }>,
  youName: string,
  youLook: AvatarLook,
): Map<string, UserPersona> {
  const author = confessionAuthorPersona(confessionId);
  const takenNames = new Set<string>([youName.toLowerCase(), author.name.toLowerCase()]);
  const takenCombos = new Set<string>([
    `${youLook.emoji}|${youLook.theme}`,
    `${author.look.emoji}|${author.look.theme}`,
  ]);

  const map = new Map<string, UserPersona>();
  for (const item of items) {
    if (item.asConfessor) {
      map.set(item.id, author);
    } else if (item.mine) {
      map.set(item.id, { name: youName, look: youLook });
    } else if (item.authorAlias) {
      map.set(item.id, personaForSeed(`username:${item.authorAlias}`, takenNames, takenCombos));
    } else {
      map.set(item.id, personaForSeed(`${confessionId}:${item.id}`, takenNames, takenCombos));
    }
  }
  return map;
}
