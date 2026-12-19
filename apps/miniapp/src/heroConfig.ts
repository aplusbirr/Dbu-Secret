import { readJson, writeJson } from './storage';

export interface HeroCopy {
  eyebrow: string;
  headline: string;
  emphasis: string;
  body: string;
  cta: string;
  assure: string;
}

export interface HeroPromptItem {
  slug: string;
  en: string;
  am: string;
}

export interface HeroConfig {
  visible: boolean;
  showStats: boolean;
  showPrompts: boolean;
  fontFamily: 'fraunces' | 'jakarta' | 'georgia' | 'system';
  fontSize: 'small' | 'medium' | 'large';
  en: HeroCopy;
  am: HeroCopy;
  prompts: HeroPromptItem[];
}

export const HERO_CONFIG_KEY = 'hero-config-v1';
const HERO_EVENT = 'dbu:hero-config';

export const DEFAULT_HERO_CONFIG: HeroConfig = {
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
  prompts: [
    { slug: 'school', en: 'Finals or library story…', am: 'የቤተ-መጻሕፍት ወይም የፈተና ታሪክ…' },
    { slug: 'crush', en: 'Campus crush note…', am: 'ለካምፓስ የልብ ስሜት…' },
    { slug: 'personal', en: 'Unspoken thought…', am: 'ያልተነገረ ሀሳብ…' },
  ],
};

export interface HeroPreset {
  id: string;
  labelEn: string;
  labelAm: string;
  en: HeroCopy;
  am: HeroCopy;
}

export const HERO_PRESETS: HeroPreset[] = [
  {
    id: 'default',
    labelEn: 'Default',
    labelAm: 'መደበኛ',
    en: DEFAULT_HERO_CONFIG.en,
    am: DEFAULT_HERO_CONFIG.am,
  },
  {
    id: 'finals',
    labelEn: 'Finals week',
    labelAm: 'የፈተና ሳምንት',
    en: {
      eyebrow: 'DBU Finals Week · @dbusecretbot',
      headline: 'Breathe out.',
      emphasis: 'The whole library is up with you.',
      body: 'Take a two-minute break between chapters. Vent about exams, laugh, or cheer someone on anonymously.',
      cta: 'Share a study confession',
      assure: 'Admins remove harmful posts · zero names attached.',
    },
    am: {
      eyebrow: 'DBU የፈተና ሳምንት · @dbusecretbot',
      headline: 'ትንሽ ተንፍስ።',
      emphasis: 'ቤተ-መጻሕፍቱ ከአንተ ጋር ነቅቷል።',
      body: 'በንባብ መካከል ለሁለት ደቂቃ እረፍ። ስለ ፈተና ተናገር፣ ሳቅ ወይም ሌሎችን በስም-አልባ አበረታታ።',
      cta: 'የጥናት ታሪክ ላክ',
      assure: 'አስተዳዳሪዎች ጎጂ ልጥፎችን ያስወግዳሉ · ስም አይታተምም።',
    },
  },
  {
    id: 'campus-night',
    labelEn: 'Late night',
    labelAm: 'የምሽት ንግግር',
    en: {
      eyebrow: 'Debre Birhan University · After Hours',
      headline: 'Still awake?',
      emphasis: 'Say what you kept quiet today.',
      body: 'Read quietly from your dorm, react honestly, or send what you wished you said earlier.',
      cta: 'Write anonymously',
      assure: 'No names. No profiles. Report harmful posts.',
    },
    am: {
      eyebrow: 'ደብረ ብርሃን ዩኒቨርሲቲ · የምሽት ሰዓት',
      headline: 'ገና አልተኛህም?',
      emphasis: 'ዛሬ በዝምታ የያዝከውን ተናገር።',
      body: 'ከዶርምህ በጸጥታ አንብብ፣ በሐቀኝነት ምላሽ ስጥ ወይም ቀደም ብለህ ያልተናገርከውን ጻፍ።',
      cta: 'በስም-አልባ ጻፍ',
      assure: 'ስምም መታወቂያም አይታተምም።',
    },
  },
  {
    id: 'welcome',
    labelEn: 'New semester',
    labelAm: 'አዲስ ሴሚስተር',
    en: {
      eyebrow: 'Welcome Back · @dbusecretbot',
      headline: 'New semester.',
      emphasis: 'Same safe campus space.',
      body: 'First week on campus or final year clearance — read real student stories or share yours quietly.',
      cta: 'Post a confession',
      assure: 'Report harmful posts · always anonymous.',
    },
    am: {
      eyebrow: 'እንኳን ደህና መጡ · @dbusecretbot',
      headline: 'አዲስ ሴሚስተር።',
      emphasis: 'ያው ደህንነቱ የተጠበቀ የግቢ ቦታ።',
      body: 'አንደኛ ዓመትም ሆነ ተመራቂ — እውነተኛ የተማሪ ታሪኮችን ያንብቡ ወይም የራስዎን በጸጥታ ያጋሩ።',
      cta: 'ማሳወቂያ ላክ',
      assure: 'ጎጂ ልጥፎችን አሳውቅ · ሁልጊዜ ስም-አልባ።',
    },
  },
];

function sanitizeCopy(raw: unknown, fallback: HeroCopy): HeroCopy {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const r = raw as Partial<HeroCopy>;
  const pick = (val: unknown, fb: string) =>
    typeof val === 'string' && val.trim().length > 0 ? val : fb;
  return {
    eyebrow: pick(r.eyebrow, fallback.eyebrow),
    headline: pick(r.headline, fallback.headline),
    emphasis: pick(r.emphasis, fallback.emphasis),
    body: pick(r.body, fallback.body),
    cta: pick(r.cta, fallback.cta),
    assure: pick(r.assure, fallback.assure),
  };
}

function sanitizePrompts(raw: unknown): HeroPromptItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_HERO_CONFIG.prompts.map((p) => ({ ...p }));
  }
  const clean = raw
    .filter((item): item is Partial<HeroPromptItem> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const fb = DEFAULT_HERO_CONFIG.prompts[idx % DEFAULT_HERO_CONFIG.prompts.length]!;
      return {
        slug: typeof item.slug === 'string' && item.slug.trim() ? item.slug : fb.slug,
        en: typeof item.en === 'string' && item.en.trim() ? item.en : fb.en,
        am: typeof item.am === 'string' && item.am.trim() ? item.am : fb.am,
      };
    });
  return clean.length > 0 ? clean : DEFAULT_HERO_CONFIG.prompts.map((p) => ({ ...p }));
}

export function readHeroConfig(): HeroConfig {
  const saved = readJson<Partial<HeroConfig> | null>(HERO_CONFIG_KEY, null);
  if (!saved || typeof saved !== 'object') {
    return {
      ...DEFAULT_HERO_CONFIG,
      en: { ...DEFAULT_HERO_CONFIG.en },
      am: { ...DEFAULT_HERO_CONFIG.am },
      prompts: DEFAULT_HERO_CONFIG.prompts.map((p) => ({ ...p })),
    };
  }
  return {
    visible: typeof saved.visible === 'boolean' ? saved.visible : DEFAULT_HERO_CONFIG.visible,
    showStats: typeof saved.showStats === 'boolean' ? saved.showStats : DEFAULT_HERO_CONFIG.showStats,
    showPrompts: typeof saved.showPrompts === 'boolean' ? saved.showPrompts : DEFAULT_HERO_CONFIG.showPrompts,
    fontFamily: saved.fontFamily === 'jakarta' || saved.fontFamily === 'georgia' || saved.fontFamily === 'system' ? saved.fontFamily : 'fraunces',
    fontSize: saved.fontSize === 'small' || saved.fontSize === 'medium' ? saved.fontSize : 'large',
    en: sanitizeCopy(saved.en, DEFAULT_HERO_CONFIG.en),
    am: sanitizeCopy(saved.am, DEFAULT_HERO_CONFIG.am),
    prompts: sanitizePrompts(saved.prompts),
  };
}

export function mergeHeroConfig(raw: unknown): HeroConfig {
  const saved = raw && typeof raw === 'object' ? raw as Partial<HeroConfig> : null;
  if (!saved) return readHeroConfig();
  return {
    visible: typeof saved.visible === 'boolean' ? saved.visible : DEFAULT_HERO_CONFIG.visible,
    showStats: typeof saved.showStats === 'boolean' ? saved.showStats : DEFAULT_HERO_CONFIG.showStats,
    showPrompts: typeof saved.showPrompts === 'boolean' ? saved.showPrompts : DEFAULT_HERO_CONFIG.showPrompts,
    fontFamily: saved.fontFamily === 'jakarta' || saved.fontFamily === 'georgia' || saved.fontFamily === 'system' ? saved.fontFamily : 'fraunces',
    fontSize: saved.fontSize === 'small' || saved.fontSize === 'medium' ? saved.fontSize : 'large',
    en: sanitizeCopy(saved.en, DEFAULT_HERO_CONFIG.en),
    am: sanitizeCopy(saved.am, DEFAULT_HERO_CONFIG.am),
    prompts: sanitizePrompts(saved.prompts),
  };
}

export function writeHeroConfig(next: HeroConfig): HeroConfig {
  const clean: HeroConfig = {
    visible: Boolean(next.visible),
    showStats: Boolean(next.showStats),
    showPrompts: Boolean(next.showPrompts),
    fontFamily: next.fontFamily,
    fontSize: next.fontSize,
    en: sanitizeCopy(next.en, DEFAULT_HERO_CONFIG.en),
    am: sanitizeCopy(next.am, DEFAULT_HERO_CONFIG.am),
    prompts: sanitizePrompts(next.prompts),
  };
  writeJson(HERO_CONFIG_KEY, clean);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(HERO_EVENT, { detail: clean }));
  }
  return clean;
}

export function resetHeroConfig(): HeroConfig {
  return writeHeroConfig(DEFAULT_HERO_CONFIG);
}

export function subscribeHeroConfig(listener: (config: HeroConfig) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<HeroConfig>).detail;
    listener(detail ?? readHeroConfig());
  };
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.endsWith(HERO_CONFIG_KEY)) {
      listener(readHeroConfig());
    }
  };
  window.addEventListener(HERO_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(HERO_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}
