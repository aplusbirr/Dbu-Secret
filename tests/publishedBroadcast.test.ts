import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({ user: { findMany: vi.fn() } }));
const envMock = vi.hoisted(() => ({ TELEGRAM_BOT_TOKEN: 'test-token' as string | undefined }));
const readMediaMock = vi.hoisted(() => vi.fn());

vi.mock('@dbu/database', () => ({ prisma: prismaMock }));
vi.mock('../apps/api/src/env.js', () => ({ env: envMock }));
vi.mock('../apps/api/src/media.js', () => ({ readMedia: readMediaMock }));

import { broadcastPublishedConfession, type PublishedConfession } from '../apps/api/src/publishedBroadcast';

const APP = 'https://dbu-secret-bot.vercel.app/';
const ID = 'confession-123456';
const EN_CARD = '📰 <b>New confession</b> · <b>#0042</b>\n🏷 Campus life';
const AM_CARD = '📰 <b>አዲስ ምስጢር</b> · <b>#0042</b>\n🏷 የካምፓስ ሕይወት';

type Answer = { ok: boolean; result?: unknown; description?: string; error_code?: number; parameters?: { retry_after?: number } };
type Call = { method: string; body: Record<string, unknown> | FormData };
let calls: Call[] = [];
let answers: Record<string, Answer[]> = {};

const fetchMock = vi.fn(async (url: string, init: { body: string | FormData }) => {
  const method = url.split('/').pop()!;
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
  calls.push({ method, body });
  const queue = answers[method];
  const answer = queue && queue.length > 1 ? queue.shift()! : queue?.[0] ?? { ok: true, result: { message_id: calls.length } };
  return new Response(JSON.stringify(answer), { status: answer.ok ? 200 : answer.error_code ?? 400 });
});

function field(call: Call, name: string): unknown {
  return call.body instanceof FormData ? call.body.get(name) : call.body[name];
}

function chat(call: Call): string {
  return String(field(call, 'chat_id'));
}

/** The messages themselves, without the "sending a photo…" status that checks a student before an upload. */
function sends(): Call[] {
  return calls.filter((call) => call.method !== 'sendChatAction');
}

function sentTo(id: string): Call {
  const call = sends().find((item) => chat(item) === id);
  if (!call) throw new Error(`nothing was sent to ${id}`);
  return call;
}

function keyboard(call: Call): unknown {
  const markup = field(call, 'reply_markup');
  return (typeof markup === 'string' ? JSON.parse(markup) : markup).inline_keyboard;
}

/** What Telegram shows and counts: the text once tags are dropped and entities decoded. */
function visible(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function quoted(html: string): string {
  return [...html.matchAll(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/g)].map((match) => visible(match[1] ?? '')).join('');
}

function confession(overrides: Partial<PublishedConfession> = {}): PublishedConfession {
  return {
    confessionId: ID,
    number: 42,
    content: 'A newly published confession.',
    categoryEn: 'Campus life',
    categoryAm: 'የካምፓስ ሕይወት',
    authorTelegramId: null,
    ...overrides,
  };
}

/** Students in the database; a third value of false means they turned new-confession messages off. */
function students(...list: Array<[bigint, string, boolean?]>) {
  const rows = list.map(([telegramId, language, alerts = true]) => ({ telegramId, language, notifyNewConfessions: alerts }));
  // Like the database: a filter on the setting leaves out every student it doesn't match.
  prismaMock.user.findMany.mockImplementation(async (query?: { where?: { notifyNewConfessions?: boolean } }) => {
    const wanted = query?.where?.notifyNewConfessions;
    return rows.filter((row) => wanted === undefined || row.notifyNewConfessions === wanted);
  });
}

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const photo = () => ({ bytes: PNG, info: { type: 'image', mime: 'image/png', size: PNG.length } });
const UPLOADED: Answer = { ok: true, result: { message_id: 1, photo: [{ file_id: 'small' }, { file_id: 'large' }] } };
const SENT: Answer = { ok: true, result: { message_id: 2 } };

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  answers = {};
  envMock.TELEGRAM_BOT_TOKEN = 'test-token';
  vi.stubEnv('MINIAPP_URL', APP);
  vi.stubGlobal('fetch', fetchMock);
  students([101n, 'en']);
  readMediaMock.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('telling students about a newly published confession', () => {
  it('sends each student a clean card in their own language, with buttons to read, reply or stop these messages', async () => {
    students([101n, 'en'], [102n, 'am']);

    await broadcastPublishedConfession(confession());

    expect(calls.map((call) => call.method)).toEqual(['sendMessage', 'sendMessage']);
    const en = sentTo('101');
    expect(field(en, 'text')).toBe(`${EN_CARD}\n\n<blockquote>A newly published confession.</blockquote>`);
    expect(field(en, 'parse_mode')).toBe('HTML');
    expect(field(en, 'link_preview_options')).toEqual({ is_disabled: true });
    expect(keyboard(en)).toEqual([
      [
        { text: '📖 Read & react', web_app: { url: `${APP}?post=42` } },
        { text: '💬 Reply', callback_data: `reply:${ID}` },
      ],
      [{ text: '🔕 Stop these messages', callback_data: 'alerts:off' }],
    ]);
    const am = sentTo('102');
    expect(field(am, 'text')).toBe(`${AM_CARD}\n\n<blockquote>A newly published confession.</blockquote>`);
    expect(keyboard(am)).toEqual([
      [
        { text: '📖 ለማንበብ ይክፈቱ', web_app: { url: `${APP}?post=42` } },
        { text: '💬 ምላሽ ይስጡ', callback_data: `reply:${ID}` },
      ],
      [{ text: '🔕 እነዚህን መልእክቶች ያቁሙ', callback_data: 'alerts:off' }],
    ]);
  });

  it('leaves out students who turned these messages off', async () => {
    students([101n, 'en'], [102n, 'am', false], [103n, 'en']);

    await broadcastPublishedConfession(confession());

    expect(calls.map(chat)).toEqual(['101', '103']);
  });

  it('leaves the category line out when the confession has none', async () => {
    await broadcastPublishedConfession(confession({ categoryEn: null, categoryAm: null }));

    expect(field(calls[0]!, 'text')).toBe(
      '📰 <b>New confession</b> · <b>#0042</b>\n\n<blockquote>A newly published confession.</blockquote>',
    );
  });

  it('shows all of a long confession in a quote the student can expand', async () => {
    const long = Array.from({ length: 150 }, (_, i) => `line ${i} of the story`).join('\n');

    await broadcastPublishedConfession(confession({ content: long }));

    const text = String(field(calls[0]!, 'text'));
    expect(text).toContain('<blockquote expandable>');
    expect(quoted(text)).toBe(long);
    expect(text).not.toContain('whole confession');
  });

  it('cuts a confession too long for one message after a word, and points to the app for the rest', async () => {
    students([101n, 'en'], [102n, 'am']);
    const long = 'word '.repeat(2000).trim();

    await broadcastPublishedConfession(confession({ content: long }));

    const text = String(field(sentTo('101'), 'text'));
    expect(visible(text).length).toBeLessThanOrEqual(4096);
    const shown = quoted(text);
    expect(shown.endsWith('word…')).toBe(true);
    expect(long.startsWith(shown.slice(0, -1))).toBe(true);
    expect(text).toContain('<i>Tap 📖 Read &amp; react to read the whole confession.</i>');
    expect(field(sentTo('102'), 'text')).toContain('<i>ሙሉውን ለማንበብ «📖 ለማንበብ ይክፈቱ»ን ይንኩ።</i>');
  });

  it('escapes HTML in the confession and the category', async () => {
    await broadcastPublishedConfession(confession({ content: 'a < b & c > d', categoryEn: 'Q&A' }));

    const text = String(field(calls[0]!, 'text'));
    expect(text).toContain('<blockquote>a &lt; b &amp; c &gt; d</blockquote>');
    expect(text).toContain('🏷 Q&amp;A');
  });

  it('leaves out the author, who gets their own message', async () => {
    students([101n, 'en'], [555n, 'en']);

    await broadcastPublishedConfession(confession({ authorTelegramId: 555n }));

    expect(calls.map(chat)).toEqual(['101']);
  });

  it('sends the photo itself with the card as its caption, uploading it only once', async () => {
    students([101n, 'en'], [102n, 'am'], [103n, 'en']);
    readMediaMock.mockResolvedValue(photo());
    answers.sendPhoto = [UPLOADED, SENT];

    await broadcastPublishedConfession(confession());

    expect(sends().map((call) => call.method)).toEqual(['sendPhoto', 'sendPhoto', 'sendPhoto']);
    const [first, ...rest] = sends();
    expect(field(first!, 'photo')).toBeInstanceOf(Blob);
    expect(field(first!, 'caption')).toBe(`${EN_CARD}\n\n<blockquote>A newly published confession.</blockquote>`);
    expect(field(first!, 'parse_mode')).toBe('HTML');
    expect(keyboard(first!)).toEqual([
      [
        { text: '📖 Read & react', web_app: { url: `${APP}?post=42` } },
        { text: '💬 Reply', callback_data: `reply:${ID}` },
      ],
      [{ text: '🔕 Stop these messages', callback_data: 'alerts:off' }],
    ]);
    for (const call of rest) expect(field(call, 'photo')).toBe('large');
    expect(field(sentTo('102'), 'caption')).toBe(`${AM_CARD}\n\n<blockquote>A newly published confession.</blockquote>`);
  });

  it('fits a long confession under the photo and points to the app for the rest', async () => {
    readMediaMock.mockResolvedValue(photo());
    answers.sendPhoto = [UPLOADED];
    const long = 'word '.repeat(600).trim();

    await broadcastPublishedConfession(confession({ content: long }));

    const caption = String(field(sends()[0]!, 'caption'));
    expect(visible(caption).length).toBeLessThanOrEqual(1024);
    expect(caption).toContain('<blockquote expandable>');
    expect(caption).toContain('read the whole confession');
    expect(long.startsWith(quoted(caption).slice(0, -1))).toBe(true);
  });

  it('shows just the heading under a photo that has no text', async () => {
    readMediaMock.mockResolvedValue(photo());
    answers.sendPhoto = [UPLOADED];

    await broadcastPublishedConfession(confession({ content: '' }));

    expect(field(sends()[0]!, 'caption')).toBe(EN_CARD);
  });

  it('checks a student can get messages before uploading the file to them', async () => {
    students([101n, 'en'], [102n, 'en'], [103n, 'en']);
    readMediaMock.mockResolvedValue(photo());
    answers.sendChatAction = [{ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, { ok: true, result: true }];
    answers.sendPhoto = [UPLOADED, SENT];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await broadcastPublishedConfession(confession());

    expect(calls.map((call) => `${call.method}:${chat(call)}`)).toEqual([
      'sendChatAction:101',
      'sendChatAction:102',
      'sendPhoto:102',
      'sendPhoto:103',
    ]);
    expect(field(calls[1]!, 'action')).toBe('upload_photo');
    expect(field(calls[2]!, 'photo')).toBeInstanceOf(Blob);
    expect(field(calls[3]!, 'photo')).toBe('large');
    warn.mockRestore();
  });

  it('uploads to the next student when the first one turns out to have blocked the bot', async () => {
    students([101n, 'en'], [102n, 'en'], [103n, 'en']);
    readMediaMock.mockResolvedValue(photo());
    answers.sendPhoto = [{ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, UPLOADED, SENT];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await broadcastPublishedConfession(confession());

    expect(sends().map((call) => `${call.method}:${chat(call)}`)).toEqual(['sendPhoto:101', 'sendPhoto:102', 'sendPhoto:103']);
    expect(field(sends()[1]!, 'photo')).toBeInstanceOf(Blob);
    expect(field(sends()[2]!, 'photo')).toBe('large');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('bot was blocked'));
    warn.mockRestore();
  });

  it('sends the card with a note instead when Telegram will not take the file', async () => {
    students([101n, 'en'], [102n, 'am']);
    readMediaMock.mockResolvedValue(photo());
    answers.sendPhoto = [{ ok: false, description: 'Bad Request: IMAGE_PROCESS_FAILED' }];
    answers.sendDocument = [{ ok: false, description: 'Bad Request: file is too big' }];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await broadcastPublishedConfession(confession());

    const sent = sends();
    expect(sent.map((call) => `${call.method}:${chat(call)}`)).toEqual([
      'sendPhoto:101',
      'sendDocument:101',
      'sendMessage:101',
      'sendMessage:102',
    ]);
    expect(field(sent[2]!, 'text')).toBe(
      `${EN_CARD}\n\n<blockquote>A newly published confession.</blockquote>\n\n📎 <i>This confession has a photo or video. Tap 📖 Read &amp; react to see it.</i>`,
    );
    expect(field(sent[3]!, 'text')).toContain('📎 <i>ይህ ምስጢር ፎቶ ወይም ቪዲዮ አለው። ለማየት «📖 ለማንበብ ይክፈቱ»ን ይንኩ።</i>');
    expect(keyboard(sent[3]!)).toEqual([
      [
        { text: '📖 ለማንበብ ይክፈቱ', web_app: { url: `${APP}?post=42` } },
        { text: '💬 ምላሽ ይስጡ', callback_data: `reply:${ID}` },
      ],
      [{ text: '🔕 እነዚህን መልእክቶች ያቁሙ', callback_data: 'alerts:off' }],
    ]);
    warn.mockRestore();
  });

  it('waits and tries again when Telegram asks the bot to slow down', async () => {
    answers.sendMessage = [{ ok: false, error_code: 429, description: 'Too Many Requests: retry after 0', parameters: { retry_after: 0 } }, SENT];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await broadcastPublishedConfession(confession());

    expect(calls.map((call) => `${call.method}:${chat(call)}`)).toEqual(['sendMessage:101', 'sendMessage:101']);
    warn.mockRestore();
  });

  it('never uploads the file again just because Telegram is busy for one student', async () => {
    students([101n, 'en'], [102n, 'en']);
    readMediaMock.mockResolvedValue(photo());
    const busy: Answer = { ok: false, error_code: 429, description: 'Too Many Requests: retry after 0', parameters: { retry_after: 0 } };
    answers.sendPhoto = [UPLOADED, busy, busy, SENT];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await broadcastPublishedConfession(confession());

    expect(sends().map((call) => `${call.method}:${chat(call)}`)).toEqual(['sendPhoto:101', 'sendPhoto:102', 'sendPhoto:102']);
    expect(sends().slice(1).every((call) => field(call, 'photo') === 'large')).toBe(true);
    warn.mockRestore();
  });

  it('still points students to an attachment it could not load', async () => {
    readMediaMock.mockRejectedValue(new Error('storage timeout'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await broadcastPublishedConfession(confession({ content: '' }));

    expect(calls.map((call) => call.method)).toEqual(['sendMessage']);
    expect(field(calls[0]!, 'text')).toBe(
      `${EN_CARD}\n\n📎 <i>This confession has a photo or video. Tap 📖 Read &amp; react to see it.</i>`,
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('storage timeout'));
    warn.mockRestore();
  });

  it('does nothing without a bot token', async () => {
    envMock.TELEGRAM_BOT_TOKEN = undefined;

    await broadcastPublishedConfession(confession());

    expect(calls).toEqual([]);
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });

  it('never throws, even when the database fails', async () => {
    prismaMock.user.findMany.mockRejectedValue(new Error('database down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(broadcastPublishedConfession(confession())).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('database down'));
    warn.mockRestore();
  });
});
