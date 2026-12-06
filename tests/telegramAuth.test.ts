import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { telegramProfileData, verifyInitData } from '../apps/api/src/telegramAuth';

const BOT_TOKEN = '4242:test-bot-token';

/** Builds initData the way Telegram signs it for a Mini App launch. */
function signedInitData(user: Record<string, unknown>, authDate = Math.floor(Date.now() / 1000)) {
  const fields: Record<string, string> = { auth_date: String(authDate), query_id: 'AAE-test', user: JSON.stringify(user) };
  const check = Object.keys(fields)
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  return [...Object.entries(fields), ['hash', hash]].map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
}

describe('verifyInitData', () => {
  it('keeps the name and @username Telegram signed', () => {
    const identity = verifyInitData(
      signedInitData({ id: 700000001, first_name: ' Abebe ', last_name: 'Kebede', username: 'abebe_k', language_code: 'am' }),
      BOT_TOKEN,
    );

    expect(identity).toEqual({
      telegramId: 700000001n,
      language: 'am',
      isTelegram: true,
      profile: { username: 'abebe_k', firstName: 'Abebe', lastName: 'Kebede' },
    });
  });

  it('drops a username that is not in Telegram’s format and fills in missing parts as empty', () => {
    const identity = verifyInitData(signedInitData({ id: 5, first_name: 'Sara', username: 'bad name/../x' }), BOT_TOKEN);
    expect(identity?.profile).toEqual({ username: null, firstName: 'Sara', lastName: null });
  });

  it('rejects data that was changed after Telegram signed it', () => {
    const tampered = signedInitData({ id: 5, username: 'sara_1' }).replace('sara_1', 'someone_else');
    expect(verifyInitData(tampered, BOT_TOKEN)).toBeNull();
  });

  it('decodes form-encoded spaces and rejects malformed or duplicated fields safely', () => {
    const encoded = signedInitData({ id: 5, first_name: 'Mekdes Abate' }).replace('Mekdes%20Abate', 'Mekdes+Abate');
    expect(verifyInitData(encoded, BOT_TOKEN)?.profile?.firstName).toBe('Mekdes Abate');
    expect(verifyInitData('auth_date=%E0%A4%A&hash=invalid&user=%ZZ', BOT_TOKEN)).toBeNull();
    expect(verifyInitData(`${signedInitData({ id: 5 })}&user=%7B%22id%22%3A6%7D`, BOT_TOKEN)).toBeNull();
  });

  it('rejects invalid Telegram user ids and unsafe auth dates', () => {
    expect(verifyInitData(signedInitData({ id: 0 }), BOT_TOKEN)).toBeNull();
    expect(verifyInitData(signedInitData({ id: 1.5 }), BOT_TOKEN)).toBeNull();
    expect(verifyInitData(signedInitData({ id: Number.MAX_SAFE_INTEGER + 1 }), BOT_TOKEN)).toBeNull();
    expect(verifyInitData(signedInitData({ id: 5 }, Math.floor(Date.now() / 1000) - 86_401), BOT_TOKEN)).toBeNull();
  });
});

describe('telegramProfileData', () => {
  it('maps a Telegram profile onto the user columns', () => {
    expect(
      telegramProfileData({ telegramId: 1n, profile: { username: 'abebe_k', firstName: 'Abebe', lastName: null } }),
    ).toEqual({ telegramUsername: 'abebe_k', telegramFirstName: 'Abebe', telegramLastName: null });
  });

  it('writes nothing for a web visitor', () => {
    expect(telegramProfileData({ telegramId: -9n })).toEqual({});
  });
});
