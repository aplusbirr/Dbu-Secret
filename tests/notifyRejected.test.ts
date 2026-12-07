import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@dbu/database', () => ({ prisma: {} }));
vi.mock('../apps/api/src/env.js', () => ({
  env: { TELEGRAM_BOT_TOKEN: 'test-token', ADMIN_TELEGRAM_IDS: [], ADMIN_URL: 'https://example.test/admin' },
}));
vi.mock('../apps/api/src/media.js', () => ({ readMedia: vi.fn(async () => null) }));

import { notifyRejected } from '../apps/api/src/notify';

const fetchMock = vi.fn();
const sentText = () => JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string).text as string;

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});

describe('rejection message', () => {
  it('names the reason in words and starts its sentence with a capital', async () => {
    await notifyRejected({ telegramId: 5n, language: 'en', number: null, reason: 'offtopic' });
    expect(sentText()).toContain('Your confession was reviewed');
    expect(sentText()).toContain('<b>Reason:</b> Off-topic');
    expect(sentText()).not.toContain('offtopic');
  });

  it('gives the reason in Amharic to an Amharic reader', async () => {
    await notifyRejected({ telegramId: 5n, language: 'am', number: null, reason: 'identifies' });
    expect(sentText()).toContain('ማንነት ይገልጻል');
    expect(sentText()).not.toContain('identifies');
    expect(sentText()).not.toContain('your confession');
  });

  it('keeps a reason it does not know, such as one the bot already wrote out', async () => {
    await notifyRejected({ telegramId: 5n, language: 'en', number: 4, reason: 'Rule violation' });
    expect(sentText()).toContain('#4 was reviewed');
    expect(sentText()).toContain('<b>Reason:</b> Rule violation');
  });
});
