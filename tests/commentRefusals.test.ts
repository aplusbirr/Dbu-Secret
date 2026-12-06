import { describe, expect, it } from 'vitest';
import { commentRefusals, confessionRefusals } from '../apps/miniapp/src/commentRefusals';

// Every code the comment endpoints refuse with (apps/api/src/routes/confessions.ts).
const CODES = ['unauthorized', 'banned', 'not_found', 'forbidden', 'validation_error', 'comment_rate_limited'];

describe("comment refusals in the reader's language", () => {
  it('has Amharic words for every refusal the comment endpoints send', () => {
    const am = commentRefusals('am');
    for (const code of CODES) expect(am[code], code).toMatch(/[\u1200-\u137F]/);
  });

  it("keeps the server's English, except for the flood guard the app words itself", () => {
    expect(commentRefusals('en')).toEqual({
      comment_rate_limited: "You're commenting very fast. Wait a moment, then send it again.",
    });
  });
});

describe("My confessions refusals in the reader's language", () => {
  // Every code editing or deleting your own confession refuses with (PATCH and DELETE /confessions/:id).
  const OWN_CODES = ['unauthorized', 'not_found', 'validation_error', 'not_editable', 'not_deletable'];

  it('has Amharic words for every refusal', () => {
    const am = confessionRefusals('am');
    for (const code of OWN_CODES) expect(am[code], code).toMatch(/[ሀ-፿]/);
    expect(Object.values(am).join(' ')).not.toContain('ኑዛዜ');
  });

  it("keeps the server's English sentences", () => {
    expect(confessionRefusals('en')).toEqual({});
  });
});
