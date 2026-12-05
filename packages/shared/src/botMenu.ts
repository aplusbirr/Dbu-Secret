export const BOT_MENU_BUTTON_IDS = ['open', 'write', 'privacy', 'help', 'channel', 'language'] as const;

export type BotMenuButtonId = (typeof BOT_MENU_BUTTON_IDS)[number];

export interface BotMenuButton {
  id: BotMenuButtonId;
  enabled: boolean;
  labelEn: string;
  labelAm: string;
}

export interface BotMenuConfig {
  buttons: BotMenuButton[];
}

export const DEFAULT_BOT_MENU_CONFIG: BotMenuConfig = {
  buttons: [
    { id: 'open', enabled: true, labelEn: '✨ Open DBU Secret', labelAm: '✨ DBU Secret ክፈት' },
    { id: 'write', enabled: true, labelEn: '✍️ Write a confession', labelAm: '✍️ ምስጢር ጻፍ' },
    { id: 'privacy', enabled: true, labelEn: '🔒 Privacy', labelAm: '🔒 ግላዊነት' },
    { id: 'help', enabled: true, labelEn: '❓ Help', labelAm: '❓ እገዛ' },
    { id: 'channel', enabled: true, labelEn: '📣 Channel', labelAm: '📣 ቻናል' },
    { id: 'language', enabled: true, labelEn: '🌐 አማርኛ', labelAm: '🌐 English' },
  ],
};

export type BotMenuConfigResult =
  | { ok: true; config: BotMenuConfig }
  | { ok: false; message: string };

export function validateBotMenuConfig(value: unknown): BotMenuConfigResult {
  if (!value || typeof value !== 'object' || !('buttons' in value) || !Array.isArray(value.buttons)) {
    return { ok: false, message: 'Provide a list of bot menu buttons.' };
  }

  const submitted = value.buttons as unknown[];
  if (submitted.length !== BOT_MENU_BUTTON_IDS.length) {
    return { ok: false, message: 'All six built-in buttons must be provided.' };
  }

  const byId = new Map<string, BotMenuButton>();
  for (const item of submitted) {
    if (!item || typeof item !== 'object') {
      return { ok: false, message: 'Each button must have an ID, enabled state, and English and Amharic labels.' };
    }

    const button = item as Record<string, unknown>;
    if (
      typeof button.id !== 'string' ||
      !BOT_MENU_BUTTON_IDS.includes(button.id as BotMenuButtonId) ||
      typeof button.enabled !== 'boolean' ||
      typeof button.labelEn !== 'string' ||
      typeof button.labelAm !== 'string'
    ) {
      return { ok: false, message: 'Each button must have a valid ID, enabled state, and English and Amharic labels.' };
    }

    if (byId.has(button.id)) {
      return { ok: false, message: 'Button IDs must be unique.' };
    }

    for (const [label, language] of [[button.labelEn, 'English'], [button.labelAm, 'Amharic']] as const) {
      if (!label.trim() || label.length > 64) {
        return { ok: false, message: `${language} button labels must be between 1 and 64 characters.` };
      }
    }

    byId.set(button.id, {
      id: button.id as BotMenuButtonId,
      enabled: button.enabled,
      labelEn: button.labelEn.trim(),
      labelAm: button.labelAm.trim(),
    });
  }

  if (!byId.get('open')?.enabled && !byId.get('write')?.enabled) {
    return { ok: false, message: 'Keep at least one primary button enabled: Open app or Write a confession.' };
  }

  return {
    ok: true,
    config: { buttons: BOT_MENU_BUTTON_IDS.map((id) => byId.get(id)!) },
  };
}
