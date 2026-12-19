import { Prisma, prisma } from '@dbu/database';

export const HOME_HERO_SETTING_ID = 'home_hero';

export const DEFAULT_HOME_HERO = {
  visible: true,
  showStats: true,
  showPrompts: true,
  fontFamily: 'fraunces',
  fontSize: 'large',
  en: {
    eyebrow: 'Debre Birhan University · @dbusecretbot',
    headline: 'Say it.',
    emphasis: 'Nobody knows it was you.',
    body: 'Read quietly, react with one tap, or share what is on your mind in under a minute.',
    cta: 'Write a confession',
    assure: 'No names. No profiles. Report harmful posts.',
  },
  am: {
    eyebrow: 'ደብረ ብርሃን ዩኒቨርሲቲ · @dbusecretbot',
    headline: 'ተናገር።',
    emphasis: 'ማንነትህ አይታወቅም።',
    body: 'በጸጥታ ያንብቡ፣ በአንድ ንክኪ ምላሽ ይስጡ ወይም ከአንድ ደቂቃ በታች የራስዎን ታሪክ ይላኩ።',
    cta: 'ማሳወቂያ ላክ',
    assure: 'ስምም መታወቂያም አይታተምም።',
  },
  prompts: [],
};

export async function readHomeHero(): Promise<typeof DEFAULT_HOME_HERO> {
  try {
    const rows = await prisma.$queryRaw<Array<{ config: unknown }>>`
      SELECT config FROM bot_menu_settings WHERE id = ${HOME_HERO_SETTING_ID} LIMIT 1
    `;
    return rows[0]?.config && typeof rows[0].config === 'object'
      ? rows[0].config as typeof DEFAULT_HOME_HERO
      : { ...DEFAULT_HOME_HERO };
  } catch {
    return { ...DEFAULT_HOME_HERO };
  }
}

export async function writeHomeHero(tx: Prisma.TransactionClient, config: unknown): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO bot_menu_settings (id, config, updated_at)
    VALUES (${HOME_HERO_SETTING_ID}, ${JSON.stringify(config)}::jsonb, NOW())
    ON CONFLICT (id) DO UPDATE
    SET config = EXCLUDED.config, updated_at = NOW()
  `;
}
