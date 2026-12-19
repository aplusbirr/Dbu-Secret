import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  user: { findMany: vi.fn() },
}));

vi.mock('@dbu/database', () => ({ prisma: prismaMock }));
vi.mock('../apps/api/src/env.js', () => ({
  env: { TELEGRAM_BOT_TOKEN: 'test-token', ADMIN_TELEGRAM_IDS: [], ADMIN_URL: 'https://example.test/admin' },
}));
vi.mock('../apps/api/src/media.js', () => ({ readMedia: vi.fn(async () => null) }));

import {
  notifyComment,
  notifyCommentPosted,
  notifyCommentReply,
  notifyNewConfessionToUsers,
  notifyPublished,
  notifyReceived,
} from '../apps/api/src/notify';

describe('published confession Telegram notifications', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('MINIAPP_URL', 'https://dbu-secret-bot.vercel.app/');
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    prismaMock.user.findMany.mockResolvedValue([{ telegramId: 123n, language: 'en' }]);
  });

  it('opens the confession inside Telegram and keeps the reply callback', async () => {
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
      {
        text: '📖 Read & react',
        web_app: { url: 'https://dbu-secret-bot.vercel.app/telegram/?v=7a94ee7&post=7' },
      },
      { text: '💬 Reply', callback_data: 'reply:confession-123456' },
    ]);
  });

  it('uses Telegram Mini App buttons for comment and publication updates', async () => {
    await notifyComment({ telegramId: 123n, language: 'en', number: 12, body: 'A helpful reply.' });
    await notifyCommentPosted({ telegramId: 123n, language: 'en', number: 12 });
    await notifyPublished({ telegramId: 123n, language: 'en', number: 13 });

    const payloads = fetchMock.mock.calls.map((call) =>
      JSON.parse((call[1] as RequestInit).body as string),
    );
    expect(payloads[0].reply_markup.inline_keyboard[0][0].web_app.url)
      .toBe('https://dbu-secret-bot.vercel.app/telegram/?v=7a94ee7&post=12');
    expect(payloads[1].text).toContain('Your comment on confession #12 has been posted.');
    expect(payloads[1].reply_markup.inline_keyboard[0][0].web_app.url)
      .toBe('https://dbu-secret-bot.vercel.app/telegram/?v=7a94ee7&post=12');
    expect(payloads[2].reply_markup.inline_keyboard[0][0].web_app.url)
      .toBe('https://dbu-secret-bot.vercel.app/telegram/?v=7a94ee7&post=13');
  });

  it('sends a reply notice with View reply and Reply', async () => {
    const replyId = '33333333-3333-4333-8333-333333333333';
    await notifyCommentReply({ telegramId: 123n, language: 'en', number: 12, body: 'Same <here>.', replyId });
    await notifyCommentReply({ telegramId: 123n, language: 'am', number: 12, body: 'Same here.', replyId });

    const [en, am] = fetchMock.mock.calls.map((call) => JSON.parse((call[1] as RequestInit).body as string));
    expect(en.text.startsWith('💬 <b>New reply to your comment</b>')).toBe(true);
    expect(en.text).toContain('confession #12');
    expect(en.text).toContain('<i>“Same &lt;here&gt;.”</i>');
    expect(en.reply_markup.inline_keyboard[0]).toEqual([
      { text: '👀 View reply', web_app: { url: `https://dbu-secret-bot.vercel.app/telegram/?v=7a94ee7&post=12&comment=${replyId}` } },
      { text: '💬 Reply', callback_data: `rc:${replyId}` },
    ]);
    // Telegram allows 64 bytes of button data.
    expect(Buffer.byteLength(en.reply_markup.inline_keyboard[0][1].callback_data)).toBeLessThanOrEqual(64);
    expect(am.text.startsWith('💬 <b>ለአስተያየትዎ አዲስ ምላሽ</b>')).toBe(true);
    expect(am.reply_markup.inline_keyboard[0].map((button: { text: string }) => button.text))
      .toEqual(['👀 ምላሹን ይመልከቱ', '💬 መልስ ይስጡ']);
  });

  it('tells the author their confession waits for review', async () => {
    await notifyReceived({ telegramId: 123n, language: 'en' });

    const payload = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string);
    expect(payload.text).toContain('Submission received');
    expect(payload.text).toContain('reviewed before publication');
  });

  it('points to the app for a media-only confession whose file it cannot send, without an empty quote', async () => {
    await notifyNewConfessionToUsers({
      confessionId: 'confession-media-only',
      number: 14,
      content: '',
      categoryEn: null,
      categoryAm: null,
      authorTelegramId: null,
    });

    const payload = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string);
    expect(payload.text).toContain('This confession has a photo or video.');
    expect(payload.text).not.toContain('<blockquote');
    expect(payload.text).not.toContain('“”');
  });
});
