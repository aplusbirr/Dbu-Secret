export {
  BOT_MENU_BUTTON_IDS,
  DEFAULT_BOT_MENU_CONFIG,
  validateBotMenuConfig,
  type BotMenuButton,
  type BotMenuButtonId,
  type BotMenuConfig,
  type BotMenuConfigResult,
} from './botMenu.js';

export function formatConfessionPost(number: number, content: string, categorySlug: string | null): string {
  const tag = categorySlug ? `\n#${categorySlug.replace(/-/g, '')}` : '';
  return `Confession #${String(number).padStart(4, '0')}\n\n${content}${tag}\n\n💬 Reply in the discussion group.\n🚫 Anonymous — identities are never published.`;
}

export function padConfessionNumber(n: number): string {
  return String(n).padStart(4, '0');
}

const ANON_ADJECTIVES = [
  'Quiet', 'Amber', 'Gentle', 'Brave', 'Silent', 'Golden', 'Curious', 'Restless',
  'Kind', 'Steady', 'Hidden', 'Honest', 'Patient', 'Bright', 'Mellow', 'Wandering',
  'Thoughtful', 'Cheerful', 'Serene', 'Bold', 'Warm', 'Distant', 'Dusty', 'Lucky',
  'Clever', 'Shy', 'Calm', 'Northern', 'Sunny', 'Humble',
];

const ANON_NOUNS = [
  'Cedar', 'Lark', 'River', 'Wolf', 'Falcon', 'Pine', 'Owl', 'Hill',
  'Comet', 'Dove', 'Maple', 'Fox', 'Rain', 'Star', 'Breeze', 'Stone',
  'Willow', 'Sparrow', 'Dawn', 'Cloud', 'Tiger', 'Meadow', 'Harbor', 'Lantern',
  'Moss', 'Raven', 'Ocean', 'Ember', 'Wren', 'Acacia',
];

/**
 * Stable, friendly anonymous name for a Telegram user.
 * Deterministic so the same account keeps the same name across devices.
 */
export function anonymousNameFor(seed: string | number): string {
  let hash = 2166136261;
  const text = String(seed);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const adjective = ANON_ADJECTIVES[Math.abs(hash) % ANON_ADJECTIVES.length] ?? 'Quiet';
  const noun = ANON_NOUNS[Math.abs(hash >> 8) % ANON_NOUNS.length] ?? 'Cedar';
  const digits = String(100 + (Math.abs(hash >> 16) % 900));
  return `${adjective} ${noun} ${digits}`;
}

export function randomAnonymousName(): string {
  return anonymousNameFor(`${Date.now()}-${Math.random()}`);
}
