import { DEFAULT_BOT_MENU_CONFIG, type BotMenuButtonId, type BotMenuConfig } from '@dbu/shared';

/* Ready-made starting points for the Outreach pages. Admins edit them before anything is sent or saved. */

export type Audience = 'all' | 'en' | 'am';

interface Text {
  title: string;
  message: string;
}

export interface BroadcastTemplate {
  id: string;
  icon: string;
  name: { en: string; am: string };
  en: Text;
  am: Text;
}

const TITLE_MAX = 100;

/* Words in [brackets] are blanks to fill in before sending. */
export const BROADCAST_TEMPLATES: BroadcastTemplate[] = [
  {
    id: 'welcome',
    icon: '👋',
    name: { en: 'Welcome', am: 'እንኳን ደህና መጡ' },
    en: {
      title: 'Welcome to DBU Secret',
      message:
        'Hi! DBU Secret is the anonymous space for DBU students.\n\n' +
        '• Share what is on your mind without your name\n' +
        '• Read and react to confessions from other students\n' +
        '• Every post is reviewed before it goes live\n\n' +
        'Tap the button below to open the app.',
    },
    am: {
      title: 'እንኳን ወደ DBU Secret በደህና መጡ',
      message:
        'ሰላም! DBU Secret ለDBU ተማሪዎች የተዘጋጀ ስም-አልባ መድረክ ነው።\n\n' +
        '• ያሰቡትን ያለ ስምዎ ያጋሩ\n' +
        '• የሌሎች ተማሪዎችን ኑዛዜዎች ያንብቡ፣ ግብረ መልስ ይስጡ\n' +
        '• እያንዳንዱ ልጥፍ ከመታተሙ በፊት ይገመገማል\n\n' +
        'መተግበሪያውን ለመክፈት ከታች ያለውን ቁልፍ ይጫኑ።',
    },
  },
  {
    id: 'exam',
    icon: '📚',
    name: { en: 'Exam week', am: 'የፈተና ሳምንት' },
    en: {
      title: 'Exams start [date]. You have got this',
      message:
        'Exam week is almost here. Take breaks, sleep enough and look after each other.\n\n' +
        'If the pressure feels heavy, write it out on DBU Secret. You are not alone.\n\n' +
        'Good luck from the DBU Secret team!',
    },
    am: {
      title: 'ፈተና [date] ይጀምራል። ይችላሉ!',
      message:
        'የፈተና ሳምንት ደርሷል። እረፍት ይውሰዱ፣ በቂ ይተኙ፣ እርስ በርሳችሁም ተደጋገፉ።\n\n' +
        'ጫናው ከበዛብዎ በDBU Secret ላይ ይጻፉት። ብቻዎን አይደሉም።\n\n' +
        'ከDBU Secret ቡድን መልካም ዕድል!',
    },
  },
  {
    id: 'rules',
    icon: '🛡️',
    name: { en: 'Rules reminder', am: 'የደንብ ማስታወሻ' },
    en: {
      title: 'A quick reminder about our rules',
      message:
        'To keep DBU Secret safe for everyone:\n\n' +
        '• No real names, phone numbers or dorm numbers\n' +
        '• No harassment, threats or hate\n' +
        '• Be kind in replies. There is a real person behind every post\n\n' +
        'Posts and replies that break these rules are removed, and repeat offenders are banned.',
    },
    am: {
      title: 'ስለ ደንቦቻችን አጭር ማስታወሻ',
      message:
        'DBU Secret ለሁሉም ደህንነቱ የተጠበቀ እንዲሆን፦\n\n' +
        '• እውነተኛ ስም፣ ስልክ ቁጥር ወይም የዶርም ቁጥር አይጻፉ\n' +
        '• ትንኮሳ፣ ዛቻ ወይም ጥላቻ አይፈቀድም\n' +
        '• በምላሾች ላይ ደግ ይሁኑ። ከእያንዳንዱ ልጥፍ ጀርባ እውነተኛ ሰው አለ\n\n' +
        'እነዚህን ደንቦች የሚጥሱ ልጥፎችና ምላሾች ይወገዳሉ፤ በተደጋጋሚ የሚጥሱም ይታገዳሉ።',
    },
  },
  {
    id: 'feature',
    icon: '✨',
    name: { en: 'New feature', am: 'አዲስ ባህሪ' },
    en: {
      title: 'New in DBU Secret: [feature]',
      message:
        'We just added [feature].\n\n' +
        '[What it does, in one or two sentences.]\n\n' +
        'Open the app to try it, and tell us what you think.',
    },
    am: {
      title: 'በDBU Secret አዲስ፦ [feature]',
      message:
        '[feature] አክለናል።\n\n' +
        '[ምን እንደሚሠራ በአንድ ወይም በሁለት ዓረፍተ ነገር።]\n\n' +
        'ለመሞከር መተግበሪያውን ይክፈቱ፤ አስተያየትዎንም ያጋሩን።',
    },
  },
  {
    id: 'maintenance',
    icon: '🛠️',
    name: { en: 'Maintenance', am: 'ጥገና' },
    en: {
      title: 'Short maintenance on [date]',
      message:
        'DBU Secret will be unavailable on [date] from [start time] to [end time] while we make improvements.\n\n' +
        'Your posts and saved items are safe. Thank you for your patience!',
    },
    am: {
      title: '[date] አጭር የጥገና ሥራ',
      message:
        'ማሻሻያዎችን ለማድረግ DBU Secret [date] ከ[start time] እስከ [end time] አይገኝም።\n\n' +
        'ልጥፎችዎና ያስቀመጧቸው ነገሮች ደህና ናቸው። ስለ ትዕግስትዎ እናመሰግናለን!',
    },
  },
  {
    id: 'event',
    icon: '🎉',
    name: { en: 'Event', am: 'ዝግጅት' },
    en: {
      title: '[Event name] on [date]',
      message:
        'Join us for [event name] on [date] at [time], [place].\n\n' +
        '[One line about what will happen.]\n\n' +
        'See you there!',
    },
    am: {
      title: '[Event name] በ[date]',
      message:
        '[event name] ላይ [date] በ[time] በ[place] ይቀላቀሉን።\n\n' +
        '[ስለ ዝግጅቱ አንድ መስመር።]\n\n' +
        'እዚያ እንገናኝ!',
    },
  },
  {
    id: 'thanks',
    icon: '💚',
    name: { en: 'Thank you', am: 'ምስጋና' },
    en: {
      title: 'Thank you, DBU',
      message:
        '[number] confessions were shared this month. Thank you for being honest, kind and supportive.\n\n' +
        'Keep looking out for each other. 💚',
    },
    am: {
      title: 'እናመሰግናለን፣ DBU',
      message:
        'በዚህ ወር [number] ኑዛዜዎች ተጋርተዋል። ስለ ታማኝነታችሁ፣ ደግነታችሁና መደጋገፋችሁ እናመሰግናለን።\n\n' +
        'እርስ በርሳችሁ መተሳሰባችሁን ቀጥሉ። 💚',
    },
  },
];

/* A broadcast is one message, so "all users" gets both languages, English first. */
export function fillTemplate(template: BroadcastTemplate, audience: Audience): Text {
  if (audience !== 'all') return { ...template[audience] };
  const both = `${template.en.title} · ${template.am.title}`;
  return {
    title: both.length <= TITLE_MAX ? both : template.en.title,
    message: `${template.en.message}\n\n— — —\n\n${template.am.message}`,
  };
}

/* The [blanks] still waiting to be filled in, each once, in reading order. */
export function findBlanks(text: string): string[] {
  const found = text.match(/\[[^\][\n]{1,60}\]/g) ?? [];
  return [...new Set(found)];
}

export interface BotMenuStyle {
  id: string;
  name: { en: string; am: string };
  description: { en: string; am: string };
  config: BotMenuConfig;
}

type Labels = Partial<Record<BotMenuButtonId, { en: string; am: string }>>;

function styled(labels: Labels, enabled: (id: BotMenuButtonId) => boolean = () => true): BotMenuConfig {
  return {
    buttons: DEFAULT_BOT_MENU_CONFIG.buttons.map((button) => ({
      ...button,
      enabled: enabled(button.id),
      labelEn: labels[button.id]?.en ?? button.labelEn,
      labelAm: labels[button.id]?.am ?? button.labelAm,
    })),
  };
}

export const BOT_MENU_STYLES: BotMenuStyle[] = [
  {
    id: 'default',
    name: { en: 'Default', am: 'መደበኛ' },
    description: { en: 'All six buttons, with icons.', am: 'ስድስቱም ቁልፎች ከምልክት ጋር።' },
    config: { buttons: DEFAULT_BOT_MENU_CONFIG.buttons.map((button) => ({ ...button })) },
  },
  {
    id: 'minimal',
    name: { en: 'Minimal', am: 'ቀላል' },
    description: { en: 'Just open, write and language.', am: 'መክፈቻ፣ መጻፊያና ቋንቋ ብቻ።' },
    config: styled({}, (id) => id === 'open' || id === 'write' || id === 'language'),
  },
  {
    id: 'clean',
    name: { en: 'Clean', am: 'ንጹህ' },
    description: { en: 'All buttons, no emoji.', am: 'ሁሉም ቁልፎች፣ ያለ ምልክት።' },
    config: styled({
      open: { en: 'Open DBU Secret', am: 'DBU Secret ክፈት' },
      write: { en: 'Write a confession', am: 'ምስጢር ጻፍ' },
      privacy: { en: 'Privacy', am: 'ግላዊነት' },
      help: { en: 'Help', am: 'እገዛ' },
      channel: { en: 'Channel', am: 'ቻናል' },
      language: { en: 'አማርኛ', am: 'English' },
    }),
  },
  {
    id: 'exam',
    name: { en: 'Exam season', am: 'የፈተና ወቅት' },
    description: { en: 'Supportive wording for exam weeks.', am: 'ለፈተና ሳምንታት የሚያበረታታ አገላለጽ።' },
    config: styled({
      open: { en: '📚 Exam stress? Open DBU Secret', am: '📚 የፈተና ጫና? DBU Secret ክፈት' },
      write: { en: '✍️ Write it out', am: '✍️ ጻፍና አውጣው' },
      help: { en: '❓ Help & support', am: '❓ እገዛና ድጋፍ' },
      channel: { en: '📣 Latest confessions', am: '📣 አዳዲስ ኑዛዜዎች' },
    }),
  },
];

/* The bot's own layout (apps/bot/src/index.ts): open; write; privacy + help; channel + language. */
const MENU_LAYOUT: BotMenuButtonId[][] = [['open'], ['write'], ['privacy', 'help'], ['channel', 'language']];

export function botMenuRows(config: BotMenuConfig, lang: 'en' | 'am'): string[][] {
  const byId = new Map(config.buttons.map((button) => [button.id, button]));
  return MENU_LAYOUT.map((row) =>
    row.flatMap((id) => {
      const button = byId.get(id);
      return button?.enabled ? [lang === 'am' ? button.labelAm : button.labelEn] : [];
    }),
  ).filter((row) => row.length > 0);
}
