import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  confession: { findUnique: vi.fn(), count: vi.fn() },
  report: { count: vi.fn() },
}));
const envMock = vi.hoisted(() => ({
  TELEGRAM_BOT_TOKEN: 'test-token',
  ADMIN_TELEGRAM_IDS: ['111'] as string[],
  ADMIN_URL: 'https://example.test/admin',
}));
const readMediaMock = vi.hoisted(() => vi.fn());
const postTalliesMock = vi.hoisted(() => vi.fn());
const reactionsMock = vi.hoisted(() => vi.fn());
const ensureUsernameMock = vi.hoisted(() => vi.fn());

vi.mock('@dbu/database', () => ({ prisma: prismaMock }));
vi.mock('../apps/api/src/env.js', () => ({ env: envMock }));
vi.mock('../apps/api/src/media.js', () => ({ readMedia: readMediaMock }));
vi.mock('../apps/api/src/queueDetails.js', () => ({ postTallies: postTalliesMock }));
vi.mock('../apps/api/src/reactionStats.js', () => ({ reactionsReceived: reactionsMock }));
vi.mock('../apps/api/src/userAliases.js', () => ({ ensureUsername: ensureUsernameMock }));

import { adminAlertMessages, alertAdminsNewConfession, type AlertInput } from '../apps/api/src/adminAlerts';

const ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const CONSOLE = 'https://example.test/admin';

function input(overrides: Partial<AlertInput> = {}): AlertInput {
  return {
    confessionId: ID,
    createdAt: new Date('2026-12-05T19:41:00Z'),
    content: "I like someone in my class & I <can't> say it.",
    language: 'en',
    category: { nameEn: 'Crush', nameAm: 'የልብ ስሜት' },
    source: 'miniapp',
    status: 'pending',
    number: null,
    media: null,
    waiting: 5,
    openReports: 2,
    author: {
      userId: 'user-1',
      shownAs: 'Quiet Cedar 214',
      telegramId: 123456789n,
      username: 'abebe',
      name: 'Abebe Kebede',
      joinedAt: new Date('2026-11-02T08:00:00Z'),
      banned: false,
      posts: { total: 4, published: 2, rejected: 1, removed: 0, waiting: 1 },
      reactions: 37,
    },
    consoleUrl: CONSOLE,
    ...overrides,
  };
}

/** What Telegram counts: the text once tags are dropped and entities decoded. */
function visible(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

function quoted(html: string): string {
  return [...html.matchAll(/<blockquote>([\s\S]*?)<\/blockquote>/g)].map((match) => visible(match[1] ?? '')).join('');
}

function link(params: Record<string, string>): string {
  const url = new URL(CONSOLE);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

describe('admin alert messages', () => {
  it('shows every detail of a new confession, with buttons into each console section', () => {
    const { caption, mediaCaption, texts, keyboard } = adminAlertMessages(input());

    expect(caption).toBeNull();
    expect(mediaCaption).toBeNull();
    expect(texts).toHaveLength(1);
    const card = texts[0]!;
    for (const detail of [
      'New confession waiting for review',
      '<code>0A1B2C</code>',
      'Sat, 5 Dec 2026, 22:41',
      'Crush · የልብ ስሜት',
      '<b>Language:</b> English',
      '<b>Sent from:</b> Mini App in Telegram',
      '<b>Attachment:</b> None',
      '5 waiting · 2 open reports',
      '<b>Shown to students as:</b> Quiet Cedar 214',
      '<b>Telegram:</b> @abebe · Abebe Kebede',
      '<b>Telegram ID:</b> <code>123456789</code>',
      '<b>Joined:</b> 2 Nov 2026 · Active',
      '4 sent · 2 published · 1 rejected · 0 removed · 1 waiting',
      '<b>Reactions received:</b> 37',
      "I like someone in my class &amp; I &lt;can't&gt; say it.",
    ]) {
      expect(card, detail).toContain(detail);
    }
    expect(keyboard).toEqual([
      [
        { text: '✅ Approve', callback_data: `mod:pub:${ID}` },
        { text: '❌ Reject', callback_data: `mod:rej:${ID}` },
      ],
      [
        { text: '👤 Author’s account', callback_data: 'mod:usr:user-1' },
        { text: '💬 Their replies', callback_data: 'mod:rep:user-1' },
      ],
      [
        { text: '📋 Queue · 5', callback_data: 'mod:q' },
        { text: '🚩 Reports · 2', callback_data: 'mod:rpts' },
      ],
      [
        { text: '📊 Overview', callback_data: 'mod:ov' },
        { text: '🗂 History', callback_data: 'mod:hist' },
      ],
    ]);
  });

  it('announces a confession that went live, with a link to it and History to take it down', () => {
    vi.stubEnv('MINIAPP_URL', 'https://app.example.test/');
    const { texts, keyboard } = adminAlertMessages(input({ status: 'published', number: 26 }));
    vi.unstubAllEnvs();
    const card = texts[0]!;

    expect(card).toContain('📢 <b>New confession published</b> · #26');
    expect(card).not.toContain('waiting for review');
    expect(card).toContain('<b>Reports:</b> 2 open reports');
    expect(card).not.toContain('5 waiting');
    expect(keyboard).toEqual([
      [{ text: '👀 View in the app', url: 'https://app.example.test/?post=26' }],
      [{ text: '🗑 Remove post', callback_data: `mod:rm:${ID}` }],
      [
        { text: '👤 Author’s account', callback_data: 'mod:usr:user-1' },
        { text: '💬 Their replies', callback_data: 'mod:rep:user-1' },
      ],
      [
        { text: '🚩 Reports · 2', callback_data: 'mod:rpts' },
        { text: '📊 Overview', callback_data: 'mod:ov' },
      ],
    ]);
  });

  it('puts the whole alert under the photo when it fits in a caption', () => {
    const { caption, mediaCaption, texts } = adminAlertMessages(
      input({ media: { type: 'image', mime: 'image/png', size: 2.4 * 1024 * 1024 } }),
    );

    expect(caption).toContain('<b>Attachment:</b> Photo · PNG · 2.4 MB');
    expect(visible(caption!).length).toBeLessThanOrEqual(1024);
    expect(mediaCaption).toBeNull();
    // Kept in case Telegram refuses the photo.
    expect(texts[0]).toContain('Photo · PNG · 2.4 MB');
  });

  it('sends the video first and the card after it when the card is too long for a caption', () => {
    const { caption, mediaCaption, texts } = adminAlertMessages(
      input({ content: 'word '.repeat(300), media: { type: 'video', mime: 'video/mp4', size: 830 * 1024 } }),
    );

    expect(caption).toBeNull();
    expect(mediaCaption).toContain('Video · MP4 · 830 KB');
    expect(mediaCaption).toContain('<code>0A1B2C</code>');
    expect(texts).toHaveLength(1);
  });

  it('continues a long confession over several messages without losing any of it', () => {
    const long = Array.from({ length: 900 }, (_, i) => `word${i} & <tag>${i % 9 === 0 ? '\n' : ' '}`).join('');
    const { texts } = adminAlertMessages(input({ content: long }));

    expect(texts.length).toBeGreaterThanOrEqual(3);
    for (const text of texts) expect(visible(text).length).toBeLessThanOrEqual(3500);
    expect(texts[1]).toContain('Full text, continued (2/');
    expect(quoted(texts.join(''))).toBe(long);
  });

  it('describes a web visitor without any Telegram identity', () => {
    const { texts, keyboard } = adminAlertMessages(input({
      source: 'web',
      author: {
        userId: 'user-web',
        shownAs: 'Bright River 512',
        telegramId: -987n,
        username: null,
        name: null,
        joinedAt: new Date('2026-12-01T08:00:00Z'),
        banned: true,
        posts: { total: 1, published: 0, rejected: 0, removed: 0, waiting: 1 },
        reactions: 0,
      },
    }));

    expect(texts[0]).toContain('<b>Sent from:</b> Website, not signed in with Telegram');
    expect(texts[0]).toContain('<b>Telegram:</b> none, this is a web visitor');
    expect(texts[0]).toContain('Banned');
    expect(texts[0]).not.toContain('Telegram ID');
    expect(keyboard[1]).toEqual([
      { text: '💬 Their replies', callback_data: 'mod:rep:user-web' },
    ]);
  });

  it('handles a confession that is only an attachment, from an account that is gone', () => {
    const { caption, keyboard } = adminAlertMessages(input({
      content: '',
      author: null,
      category: null,
      source: 'bot',
      media: { type: 'image', mime: 'image/gif', size: 4000 },
    }));

    expect(caption).toContain('<b>Category:</b> None (shown as Other)');
    expect(caption).toContain('<b>Sent from:</b> Bot chat');
    expect(caption).toContain('GIF animation · 4 KB');
    expect(caption).toContain('No text, attachment only');
    expect(caption).toContain('<b>Author:</b> unknown, the account no longer exists');
    expect(keyboard.flat().map((button) => button.text)).not.toContain('💬 Their replies');
  });
});

/* ---------- sending ---------- */

type Call = { method: string; body: Record<string, unknown> | FormData };
let calls: Call[] = [];
let answers: Record<string, Array<{ ok: boolean; result?: unknown; description?: string }>> = {};

const fetchMock = vi.fn(async (url: string, init: { body: string | FormData }) => {
  const method = url.split('/').pop()!;
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
  calls.push({ method, body });
  const queue = answers[method];
  const answer = queue && queue.length > 1 ? queue.shift()! : queue?.[0] ?? { ok: true, result: { message_id: calls.length } };
  return new Response(JSON.stringify(answer), { status: answer.ok ? 200 : 400 });
});

function field(call: Call, name: string): unknown {
  return call.body instanceof FormData ? call.body.get(name) : call.body[name];
}

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  answers = {};
  envMock.TELEGRAM_BOT_TOKEN = 'test-token';
  envMock.ADMIN_TELEGRAM_IDS = ['111'];
  vi.stubGlobal('fetch', fetchMock);
  prismaMock.confession.findUnique.mockResolvedValue({
    id: ID,
    content: 'A short confession for the alert.',
    language: 'am',
    createdAt: new Date('2026-12-05T19:41:00Z'),
    category: { nameEn: 'Personal', nameAm: 'ግላዊ' },
    author: {
      id: 'user-1',
      alias: null,
      telegramId: 123456789n,
      telegramUsername: 'abebe',
      telegramFirstName: 'Abebe',
      telegramLastName: null,
      isBanned: false,
      createdAt: new Date('2026-11-02T08:00:00Z'),
    },
  });
  prismaMock.confession.count.mockResolvedValue(3);
  prismaMock.report.count.mockResolvedValue(0);
  postTalliesMock.mockResolvedValue(new Map([['user-1', { total: 2, published: 1, rejected: 0, removed: 0, waiting: 1 }]]));
  reactionsMock.mockResolvedValue(new Map([['user-1', { total: 9 }]]));
  ensureUsernameMock.mockResolvedValue('Quiet Cedar 214');
  readMediaMock.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('alerting admins', () => {
  it('gathers the details from the database and sends one text alert per admin', async () => {
    envMock.ADMIN_TELEGRAM_IDS = ['111', '222'];

    await alertAdminsNewConfession({ confessionId: ID, source: 'bot' });

    expect(prismaMock.confession.count).toHaveBeenCalledWith({
      where: { status: { in: ['pending', 'under_review', 'revision_requested'] } },
    });
    expect(prismaMock.report.count).toHaveBeenCalledWith({ where: { status: 'open' } });
    expect(calls.map((call) => [call.method, field(call, 'chat_id')])).toEqual([
      ['sendMessage', '111'],
      ['sendMessage', '222'],
    ]);
    const text = String(field(calls[0]!, 'text'));
    expect(text).toContain('<b>Language:</b> Amharic');
    expect(text).toContain('Personal · ግላዊ');
    expect(text).toContain('3 waiting · no open reports');
    expect(text).toContain('<b>Shown to students as:</b> Quiet Cedar 214');
    expect(text).toContain('2 sent · 1 published');
    expect(text).toContain('<b>Reactions received:</b> 9');
    expect(field(calls[0]!, 'parse_mode')).toBe('HTML');
    expect(field(calls[0]!, 'reply_markup')).toEqual(expect.objectContaining({ inline_keyboard: expect.any(Array) }));
  });

  it('announces a published confession by its number', async () => {
    const row = await prismaMock.confession.findUnique();
    prismaMock.confession.findUnique.mockResolvedValueOnce({ ...row, status: 'published', confessionNumber: 26 });

    await alertAdminsNewConfession({ confessionId: ID, source: 'bot' });

    expect(prismaMock.confession.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({ select: expect.objectContaining({ status: true, confessionNumber: true }) }),
    );
    const text = String(field(calls[0]!, 'text'));
    expect(text).toContain('New confession published</b> · #26');
    const buttons = (field(calls[0]!, 'reply_markup') as { inline_keyboard: Array<Array<{ text: string }>> }).inline_keyboard;
    expect(buttons[0]?.[0]?.text).toBe('👀 View in the app');
  });

  it('hides the bot owner identity in alerts even when sent to other admins', async () => {
    envMock.ADMIN_TELEGRAM_IDS = ['111', '222'];
    const row = await prismaMock.confession.findUnique();
    prismaMock.confession.findUnique.mockResolvedValueOnce({
      ...row,
      author: {
        ...row.author,
        telegramId: 111n,
        telegramUsername: 'secret_owner',
        telegramFirstName: 'Secret',
        telegramLastName: 'Owner',
      },
    });

    await alertAdminsNewConfession({ confessionId: ID, source: 'miniapp' });

    const text = String(field(calls[0]!, 'text'));
    expect(text).not.toContain('secret_owner');
    expect(text).not.toContain('Secret Owner');
    expect(text).not.toContain('111');
    const markupStr = JSON.stringify(field(calls[0]!, 'reply_markup'));
    expect(markupStr).not.toContain('mod:usr:');
    expect(markupStr).not.toContain('mod:rep:');
  });

  it('uploads the photo once, then reuses Telegram’s copy for the next admin', async () => {
    envMock.ADMIN_TELEGRAM_IDS = ['111', '222'];
    readMediaMock.mockResolvedValue({ bytes: PNG, info: { type: 'image', mime: 'image/png', size: PNG.length } });
    answers.sendPhoto = [{ ok: true, result: { photo: [{ file_id: 'small' }, { file_id: 'large' }] } }];

    await alertAdminsNewConfession({ confessionId: ID, source: 'miniapp' });

    expect(calls.map((call) => call.method)).toEqual(['sendPhoto', 'sendPhoto']);
    const upload = calls[0]!;
    expect(upload.body).toBeInstanceOf(FormData);
    expect(field(upload, 'chat_id')).toBe('111');
    expect(field(upload, 'photo')).toBeInstanceOf(Blob);
    expect(String(field(upload, 'caption'))).toContain('A short confession for the alert.');
    expect(JSON.parse(String(field(upload, 'reply_markup'))).inline_keyboard[0][0].text).toBe('✅ Approve');
    expect(field(calls[1]!, 'chat_id')).toBe('222');
    expect(field(calls[1]!, 'photo')).toBe('large');
  });

  it('sends a video as a document when Telegram will not take it as a video', async () => {
    readMediaMock.mockResolvedValue({ bytes: PNG, info: { type: 'video', mime: 'video/mp4', size: PNG.length } });
    answers.sendVideo = [{ ok: false, description: 'Bad Request: wrong file' }];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await alertAdminsNewConfession({ confessionId: ID, source: 'miniapp' });

    expect(calls.map((call) => call.method)).toEqual(['sendVideo', 'sendDocument']);
    expect(field(calls[1]!, 'document')).toBeInstanceOf(Blob);
    expect(String(field(calls[1]!, 'caption'))).toContain('A short confession for the alert.');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('refused sendVideo'));
    warn.mockRestore();
  });

  it('still sends every detail, with a note, when the attachment cannot be sent at all', async () => {
    readMediaMock.mockResolvedValue({ bytes: PNG, info: { type: 'image', mime: 'image/png', size: PNG.length } });
    answers.sendPhoto = [{ ok: false, description: 'Bad Request: IMAGE_PROCESS_FAILED' }];
    answers.sendDocument = [{ ok: false, description: 'Bad Request: file is too big' }];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await alertAdminsNewConfession({ confessionId: ID, source: 'miniapp' });

    expect(calls.map((call) => call.method)).toEqual(['sendPhoto', 'sendDocument', 'sendMessage']);
    expect(String(field(calls[2]!, 'text'))).toContain('could not be shown in Telegram');
    expect(field(calls[2]!, 'reply_markup')).toBeDefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('IMAGE_PROCESS_FAILED'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('file is too big'));
    warn.mockRestore();
  });

  it('says so when the attachment cannot be read from storage', async () => {
    readMediaMock.mockRejectedValue(new Error('storage timeout'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await alertAdminsNewConfession({ confessionId: ID, source: 'miniapp' });

    expect(calls.map((call) => call.method)).toEqual(['sendMessage']);
    const text = String(field(calls[0]!, 'text'));
    expect(text).toContain('could not be shown in Telegram');
    expect(text).toContain('<b>Attachment:</b> Could not be loaded');
    warn.mockRestore();
  });

  it('puts the buttons on the last message of a long alert only', async () => {
    prismaMock.confession.findUnique.mockResolvedValue({
      id: ID,
      content: 'long text '.repeat(900),
      language: 'en',
      createdAt: new Date('2026-12-05T19:41:00Z'),
      category: null,
      author: null,
    });

    await alertAdminsNewConfession({ confessionId: ID, source: 'miniapp' });

    expect(calls.length).toBeGreaterThanOrEqual(3);
    expect(calls.slice(0, -1).every((call) => field(call, 'reply_markup') === undefined)).toBe(true);
    expect(field(calls.at(-1)!, 'reply_markup')).toBeDefined();
  });

  it('does nothing without a bot token or an admin to tell', async () => {
    envMock.TELEGRAM_BOT_TOKEN = '';
    await alertAdminsNewConfession({ confessionId: ID, source: 'bot' });
    envMock.TELEGRAM_BOT_TOKEN = 'test-token';
    envMock.ADMIN_TELEGRAM_IDS = [];
    await alertAdminsNewConfession({ confessionId: ID, source: 'bot' });

    expect(calls).toEqual([]);
    expect(prismaMock.confession.findUnique).not.toHaveBeenCalled();
  });

  it('never throws, even when the database fails', async () => {
    prismaMock.confession.findUnique.mockRejectedValue(new Error('connection lost'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(alertAdminsNewConfession({ confessionId: ID, source: 'bot' })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
