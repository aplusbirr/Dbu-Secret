import { describe, expect, it } from 'vitest';
import { DEFAULT_BOT_MENU_CONFIG, validateBotMenuConfig } from '@dbu/shared';
import {
  BOT_MENU_STYLES,
  BROADCAST_TEMPLATES,
  botMenuRows,
  fillTemplate,
  findBlanks,
} from '../apps/admin/src/outreachData';

describe('broadcast templates', () => {
  it('has broadcast starters, each written in English and Amharic', () => {
    expect(BROADCAST_TEMPLATES.map((t) => t.id)).toEqual([
      'welcome',
      'exam',
      'rules',
      'feature',
      'maintenance',
      'event',
      'thanks',
      'campus-update',
      'survey',
      'student-support',
      'library',
      'registration',
      'safety',
      'milestone',
      'weekend',
      'contest',
      'feedback',
    ]);
    for (const template of BROADCAST_TEMPLATES) {
      for (const lang of ['en', 'am'] as const) {
        expect(template[lang].title.trim(), `${template.id} ${lang} title`).not.toBe('');
        expect(template[lang].message.trim(), `${template.id} ${lang} message`).not.toBe('');
        expect(template.name[lang].trim()).not.toBe('');
      }
    }
  });

  it('fits every template within the broadcast limits, for every audience', () => {
    for (const template of BROADCAST_TEMPLATES) {
      for (const audience of ['all', 'en', 'am'] as const) {
        const { title, message } = fillTemplate(template, audience);
        expect(title.length, `${template.id}/${audience} title`).toBeLessThanOrEqual(100);
        expect(message.length, `${template.id}/${audience} message`).toBeLessThanOrEqual(3900);
      }
    }
  });

  it('fills one language for a language audience, and both for everyone', () => {
    const template = BROADCAST_TEMPLATES.find((t) => t.id === 'rules')!;

    expect(fillTemplate(template, 'en')).toEqual(template.en);
    expect(fillTemplate(template, 'am')).toEqual(template.am);

    const all = fillTemplate(template, 'all');
    expect(all.title).toBe(`${template.en.title} · ${template.am.title}`);
    expect(all.message.startsWith(template.en.message)).toBe(true);
    expect(all.message.endsWith(template.am.message)).toBe(true);
  });

  it('uses the English title alone when both would not fit', () => {
    const long = {
      ...BROADCAST_TEMPLATES[0]!,
      en: { title: 'E'.repeat(60), message: 'e' },
      am: { title: 'A'.repeat(60), message: 'a' },
    };

    expect(fillTemplate(long, 'all').title).toBe('E'.repeat(60));
  });

  it('lists each blank still to fill once, in order', () => {
    expect(findBlanks('On [date] at [time], see you [date]')).toEqual(['[date]', '[time]']);
    expect(findBlanks('Nothing left to fill.')).toEqual([]);
    expect(findBlanks('[]')).toEqual([]);
  });
});

describe('bot button styles', () => {
  it('only offers styles the server accepts', () => {
    expect(BOT_MENU_STYLES.map((s) => s.id)).toEqual(['default', 'minimal', 'clean', 'exam']);
    for (const style of BOT_MENU_STYLES) {
      expect(validateBotMenuConfig(style.config).ok, style.id).toBe(true);
    }
  });

  it('starts from the default buttons', () => {
    expect(BOT_MENU_STYLES[0]!.config).toEqual(DEFAULT_BOT_MENU_CONFIG);
  });
});

describe('bot menu preview rows', () => {
  it('lays the buttons out the way the bot does', () => {
    const rows = botMenuRows(DEFAULT_BOT_MENU_CONFIG, 'en');

    expect(rows.map((row) => row.length)).toEqual([1, 1, 2, 2]);
    expect(rows[0]).toEqual(['✨ Open DBU Secret']);
    expect(rows[2]).toEqual(['🔒 Privacy', '❓ Help']);
  });

  it('drops switched-off buttons and empty rows, in the chosen language', () => {
    const config = {
      buttons: DEFAULT_BOT_MENU_CONFIG.buttons.map((button) => ({
        ...button,
        enabled: button.id === 'open' || button.id === 'language',
      })),
    };

    expect(botMenuRows(config, 'en')).toEqual([['✨ Open DBU Secret'], ['🌐 አማርኛ']]);
    expect(botMenuRows(config, 'am')).toEqual([['✨ DBU Secret ክፈት'], ['🌐 English']]);
  });
});
