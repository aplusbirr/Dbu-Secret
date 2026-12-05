import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findMany: vi.fn() },
}));

vi.mock('@dbu/database', () => ({ prisma: prismaMock }));
vi.mock('../apps/api/src/env.js', () => ({
  env: { TELEGRAM_BOT_TOKEN: 'test-token', ADMIN_TELEGRAM_IDS: [], ADMIN_URL: 'https://example.test/admin' },
}));

import { notifyNewConfessionToUsers } from '../apps/api/src/notify';

describe('published confession Telegram notifications', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('MINIAPP_URL', 'https://dbu-secret-bot.vercel.app/');
    fetchMock.mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    prismaMock.user.findMany.mockResolvedValue([{ telegramId: 123n, language: 'en' }]);
  });

  it('keeps the read link and adds a callback button for replying', async () => {
    await notifyNewConfessionToUsers({
      confessionId: 'confession-123456',
      number: 7,
      content: 'A newly published confession.',
      categoryEn: 'Campus life',
      categoryAm: 'የካምፓስ ሕይወት',
      authorTelegramId: null,
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const payload = JSON.parse(request.body as string);
    expect(payload.reply_markup.inline_keyboard[0]).toEqual([
      { text: '📖 Read confession', url: 'https://dbu-secret-bot.vercel.app/' },
      { text: '💬 Reply', callback_data: 'reply:confession-123456' },
    ]);
  });
});
