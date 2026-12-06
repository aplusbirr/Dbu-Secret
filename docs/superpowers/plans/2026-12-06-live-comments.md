# Live, Unlimited Comments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the comment sheet a live conversation. New comments appear within seconds while it is open, every comment loads, a comment can hold 2,000 characters, and a hidden flood guard (15 per 60 s per account) holds off spam in the API and the bot.

**Architecture:** The API's comment list gains keyset pages (`cursor`) and a `since` filter. Every answer carries `nextCursor` and `pollFrom`, which is the server clock minus a 30 s overlap. The Mini App loads every page when the sheet opens. While the sheet is open and the app is on screen, a small poller asks for comments since `pollFrom` every 5 s. Pure helpers merge arrivals by id, keep on-screen threads on screen and hold the reader's place. The limits live in `@dbu/types` and are enforced by zod (API create and edit), the POST route and the bot's reply handler.

**Tech Stack:** Fastify + Prisma 5.22 on Neon Postgres, Telegraf, React 18 + Vite, zod, Vitest (node environment, no DOM).

**Spec:** `docs/superpowers/specs/2026-12-06-live-comments-design.md`

## Global Constraints

- **Comment length.**
  - At most **2,000** characters, counted as JavaScript `.length`.
  - Applies in the Mini App (composer and edit box), the API (create and edit) and the bot.
  - API message: `Comments must be 2,000 characters or fewer.`
- **Flood guard.**
  - An account may post at most **15 comments in any 60 seconds**, counted over all statuses and all confessions, in the API and the bot.
  - Edits and likes don't count.
  - API refusal: HTTP 429, code `comment_rate_limited`, message `You're commenting very fast. Wait a moment, then send it again.`
- **Where the numbers live.**
  - In `@dbu/types` as `COMMENT_MAX_LENGTH` and `COMMENT_FLOOD_LIMIT`, never as `@dbu/database` exports.
  - The Mini App has no `@dbu/*` dependency. It keeps `COMMENT_MAX = 2000` in `apps/miniapp/src/api.ts`, and a test fails if the two numbers differ.
- **Live checks.**
  - Every **5 s** while the sheet is open and `document.visibilityState === 'visible'`.
  - Never in demo threads (`confession.id` starting `demo-`).
  - Each check starts at the server's `pollFrom` (server clock − **30 s**). The phone's clock is never used.
- **Paging.**
  - Pages of **200**, ordered by `createdAt` then `id`.
  - The sheet shows **20** threads at a time, then a "View more comments" button (en `View more comments`, am `ተጨማሪ አስተያየቶችን ይመልከቱ`).
- **Visibility.** Every comment query keeps the Stage 1 rule, `VISIBLE_COMMENT` in `apps/api/src/routes/confessions.ts`.
- **Old app versions.** A GET without the new parameters still returns the first 200 comments with today's item fields. `nextCursor` and `pollFrom` are additions.
- **Copy.** English and Amharic for every new string. The Amharic in this plan is final copy.
- **Tests.**
  - Vitest runs in the node environment: no DOM, no `window`.
  - Tests mock `@dbu/database` with explicit exports and use made-up ids only.
  - `@dbu/types` and `@dbu/validation` load for real.
- **Commits.**
  - Other writers share this working tree, so there are no per-task commits.
  - Task 7 asks the owner, then commits only this plan's files from a clean copy, as described in the memory note on shared-tree commits.
  - Never `git add -A`.

## Review Focus

1. **The viewer's own comment comes back from a live check**, before or after the POST answers. It must appear once.
   - Task 5 test: `ignores a comment the list already has`.
   - Task 6 sends through `mergeArrivals`.
2. **Someone reading halfway down when a comment lands above them.** The text under their eyes must not move.
   - Task 5 tests for `holdReadingPosition`.
3. **A "View reply" link to a comment in thread 35.** The window must grow to show that thread.
   - Task 5 test: `reveals a thread past the window`, used by Task 6's focus effect.
4. **The app goes to the background with the sheet open.** No checks until it returns, then one check at once.
   - Task 4 tests: `does not check while the app is hidden` and `checks at once when poked while visible`.
5. **A check fails (no connection).** The next check must start from the last good `pollFrom`, so nothing written in the meantime is skipped.
   - Task 4 test: `keeps its place when a check fails`.

---

### Task 1: Shared limits, 2,000 characters and the flood guard in the API

**Files:**
- Modify: `packages/types/src/index.ts` (append the constants)
- Modify: `packages/validation/src/index.ts:78-84` (`commentSchema`)
- Modify: `prisma/schema.prisma:215-217` (Comment indexes)
- Modify: `apps/api/src/routes/confessions.ts:786-798` (POST `/:id/comments`, after the ban check)
- Test: `tests/validation.test.ts:99-104`, `tests/commentThreads.test.ts` (new `describe('comment limits')`)
- Mocks only: `tests/background.test.ts`, `tests/confessionCommentsAccess.test.ts`. Both post comments, so each needs `count: vi.fn()` in the `comment` mock, resolved `0` in `beforeEach`.

**Interfaces:**
- Produces, in `@dbu/types`:
  ```ts
  /** The longest comment, in JavaScript string length, everywhere comments are written. */
  export const COMMENT_MAX_LENGTH = 2000;
  /** At most `count` comments per account in any `windowMs`, all statuses and confessions together. */
  export const COMMENT_FLOOD_LIMIT = { count: 15, windowMs: 60_000 } as const;
  ```

- [ ] **Step 1: Write the failing tests**

In `tests/validation.test.ts`, change the length lines of `rejects an empty or whitespace comment` to:
```ts
expect(commentSchema.safeParse({ content: 'x'.repeat(2001) }).success).toBe(false);
expect(commentSchema.safeParse({ content: 'x'.repeat(2000) }).success).toBe(true);
```

In `tests/commentThreads.test.ts`, change the `comment` mock to `{ findMany, findFirst, create, count: vi.fn(), updateMany: vi.fn() }`, add `prismaMock.comment.count.mockResolvedValue(0)` to `beforeEach`, and add:
```ts
describe('comment limits', () => {
  it('accepts a 2,000-character comment', async () => {
    expect((await postComment({ content: 'x'.repeat(2000) })).statusCode).toBe(201);
  });

  it('refuses a 2,001-character comment', async () => {
    const res = await postComment({ content: 'x'.repeat(2001) });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe('Comments must be 2,000 characters or fewer.');
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
  });

  it('refuses a 16th comment within a minute and saves nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T10:00:00Z'));
    prismaMock.comment.count.mockResolvedValue(15);
    const res = await postComment({ content: 'One more thought.' });
    vi.useRealTimers();
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatchObject({
      code: 'comment_rate_limited',
      message: "You're commenting very fast. Wait a moment, then send it again.",
    });
    expect(prismaMock.comment.count).toHaveBeenCalledWith({
      where: { authorId: 'user-2', createdAt: { gte: new Date('2026-12-06T09:59:00Z') } },
    });
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
  });

  it('allows the 15th comment within a minute', async () => {
    prismaMock.comment.count.mockResolvedValue(14);
    expect((await postComment({ content: 'Still here.' })).statusCode).toBe(201);
  });

  it('lets an edit of 2,000 characters through without counting it', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-2' });
    prismaMock.comment.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.comment.count.mockResolvedValue(15);
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/v1/confessions/${CONFESSION}/comments/${TARGET}`,
      headers: { 'x-anonymous-id': 'stable-commenter' },
      payload: { content: 'y'.repeat(2000) },
    });
    expect(res.statusCode).toBe(200);
    expect(prismaMock.comment.count).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run tests/validation.test.ts tests/commentThreads.test.ts`
Expected: FAIL. The 2,000-character cases get 400 with the 600 message, and the 16th comment gets 201. `allows the 15th comment` already passes; it guards against blocking too much.

- [ ] **Step 3: Implement the limits**

- Add the two constants to `packages/types/src/index.ts`.
- Change `commentSchema.content` to `.max(COMMENT_MAX_LENGTH, { message: 'Comments must be 2,000 characters or fewer.' })`, importing from `@dbu/types`.
- Add `@@index([authorId, createdAt])` to `model Comment`. The flood count runs on every new comment. The build's `prisma db push` only adds the index.
- In POST `/:id/comments`, right after the `isBanned` refusal:
  - Count `prisma.comment.count({ where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - COMMENT_FLOOD_LIMIT.windowMs) } } })`.
  - At `>= COMMENT_FLOOD_LIMIT.count`, return `reply.status(429).send(errorShape('comment_rate_limited', "You're commenting very fast. Wait a moment, then send it again."))`.
- Leave PATCH and the like routes alone.
- Add the `count` mocks to `tests/background.test.ts` and `tests/confessionCommentsAccess.test.ts`.

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx vitest run tests/validation.test.ts tests/commentThreads.test.ts tests/background.test.ts tests/confessionCommentsAccess.test.ts`
Expected: PASS.
Run: `npx vitest run`
Expected: every suite passes.

### Task 2: The bot's limits

**Files:**
- Modify: `apps/bot/src/index.ts`. Copy goes in the en block (~line 95) and the am block (~line 208). The checks go in the reply branch of `bot.on('text')` (~lines 1106-1141).
- Test: `tests/botCommentReplies.test.ts`
- Mocks only: `tests/botButtons.test.ts` needs `count` in its `comment` mock, resolved `0`.

**Interfaces:**
- Consumes: `COMMENT_MAX_LENGTH` and `COMMENT_FLOOD_LIMIT` from `@dbu/types` (Task 1).
- Produces these copy keys, final text:
  - en `replyTooLong: (max: string) => \`Comments can be at most ${max} characters. Shorten it and send it again, or send /cancel to stop.\``
  - en `replyTooFast: \`You're commenting very fast. Wait a moment, then send it again.\``
  - am `replyTooLong: (max: string) => \`አስተያየት ቢበዛ ${max} ቁምፊዎች ሊኖሩት ይችላል። አሳጥረው እንደገና ይላኩ፣ ወይም ለማቋረጥ /cancel ይላኩ።\``
  - am `replyTooFast: \`በጣም በፍጥነት አስተያየት እየሰጡ ነው። ትንሽ ቆይተው እንደገና ይላኩ።\``

- [ ] **Step 1: Write the failing tests**

Add `count: vi.fn()` to the `comment` mock and `prismaMock.comment.count.mockResolvedValue(0)` to `beforeEach`, then:
```ts
describe('reply limits', () => {
  it('refuses a reply over 2,000 characters and keeps the reply open', async () => {
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);
    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'x'.repeat(2001)) as never);

    expect(prismaMock.comment.create).not.toHaveBeenCalled();
    const refusal = sent().at(-1)!;
    expect(refusal.payload.text).toBe('Comments can be at most 2,000 characters. Shorten it and send it again, or send /cancel to stop.');
    expect(refusal.payload.reply_markup).toMatchObject({ force_reply: true });

    await newBot({ storage: shared }).handleUpdate(messageUpdate(3, 7, 'Shorter now.') as never);
    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ content: 'Shorter now.', replyToId: COMMENT }),
    }));
  });

  it('accepts a reply of exactly 2,000 characters', async () => {
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);
    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'x'.repeat(2000)) as never);
    expect(prismaMock.comment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ content: 'x'.repeat(2000) }),
    }));
  });

  it('refuses a 16th comment within a minute and keeps the reply open', async () => {
    prismaMock.comment.count.mockResolvedValueOnce(15);
    const shared = memoryStorage();
    await newBot({ storage: shared }).handleUpdate(callbackUpdate(1, 5, `rc:${COMMENT}`) as never);
    await newBot({ storage: shared }).handleUpdate(messageUpdate(2, 6, 'One more.') as never);

    expect(prismaMock.comment.count).toHaveBeenCalledWith({
      where: { authorId: 'user-1', createdAt: { gte: expect.any(Date) } },
    });
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
    const refusal = sent().at(-1)!;
    expect(refusal.payload.text).toBe("You're commenting very fast. Wait a moment, then send it again.");
    expect(refusal.payload.reply_markup).toMatchObject({ force_reply: true });

    await newBot({ storage: shared }).handleUpdate(messageUpdate(3, 7, 'One more.') as never);
    expect(prismaMock.comment.create).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run tests/botCommentReplies.test.ts`
Expected: FAIL. The 2,001-character reply and the 16th comment are both saved. The 2,000-character test already passes; it pins the boundary.

- [ ] **Step 3: Implement the checks in the reply branch**

Both refusals reply with `Markup.forceReply().placeholder(tr(replyState.language).placeholders.comment)` and leave `ctx.session.reply` in place, as `replyEmpty` does today.

- **Length.** After the empty check and before any database call, refuse `content.length > COMMENT_MAX_LENGTH` with `replyTooLong(COMMENT_MAX_LENGTH.toLocaleString('en-US'))`.
- **Flood.** After the ban check, count `{ where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - COMMENT_FLOOD_LIMIT.windowMs) } } }`. At `>= COMMENT_FLOOD_LIMIT.count`, reply `replyTooFast`.
- Add the copy keys to both languages and the `count` mock to `tests/botButtons.test.ts`.
- Edit the Amharic lines with a node script that checks each anchor matches exactly once, and keep the file's line endings.

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx vitest run tests/botCommentReplies.test.ts tests/botButtons.test.ts`
Expected: PASS.

### Task 3: Pages and live checks in the comment list API

**Files:**
- Modify: `packages/validation/src/index.ts` (new `commentListQuerySchema`)
- Modify: `apps/api/src/routes/confessions.ts:616-666` (GET `/:id/comments`)
- Test: `tests/validation.test.ts`, `tests/commentThreads.test.ts` (new `describe('pages and live checks')`)

**Interfaces:**
- Produces, in `@dbu/validation`:
  ```ts
  export const commentListQuerySchema = z.object({
    cursor: z.string().uuid().optional(),
    since: z.string().datetime().optional(),
  });
  ```
- Produces, over HTTP: `GET /api/v1/confessions/:id/comments[?cursor=<comment id>][&since=<ISO time>]` returns `200 { items, viewerIsAuthor, nextCursor: string | null, pollFrom: string }`.
  - `items`: at most 200, in `createdAt` then `id` order, with today's item fields.
  - `cursor`: continue after that comment, using Prisma `cursor: { id }, skip: 1`.
  - `since`: only comments with `createdAt >= since`.
  - `nextCursor`: the 200th item's id when more follow, otherwise `null`.
  - `pollFrom`: the ISO time 30 s before the server read the list, taken before the query.
  - A bad `cursor` or `since` returns `400 validation_error` before any database call.

- [ ] **Step 1: Write the failing tests**

In `tests/validation.test.ts`:
```ts
it('accepts a comment id cursor and an ISO time, and nothing else', () => {
  expect(commentListQuerySchema.safeParse({ cursor: '22222222-2222-4222-8222-222222222222', since: '2026-12-06T09:59:30.000Z' }).success).toBe(true);
  expect(commentListQuerySchema.safeParse({ cursor: 'abc' }).success).toBe(false);
  expect(commentListQuerySchema.safeParse({ since: 'yesterday' }).success).toBe(false);
});
```

In `tests/commentThreads.test.ts`:
```ts
const VISIBLE_WHERE = { confessionId: CONFESSION, status: 'published', OR: [{ parentId: null }, { parent: { status: 'published' } }] };
const row = (id: string, at = '2026-12-06T09:00:00Z') => ({
  id, content: `Comment ${id}`, createdAt: new Date(at), asConfessor: false, parentId: null, replyToId: null,
  author: { id: 'someone', alias: 'Bold River' }, _count: { likes: 0 },
});
const getComments = (query = '') => app.inject({ method: 'GET', url: `/api/v1/confessions/${CONFESSION}/comments${query}` });

describe('pages and live checks', () => {
  it('gives an app without paging the first 200 comments and where to go on', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T10:00:00Z'));
    prismaMock.comment.findMany.mockResolvedValue(Array.from({ length: 201 }, (_, i) => row(`id-${i}`)));
    const res = await getComments();
    vi.useRealTimers();

    expect(prismaMock.comment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: VISIBLE_WHERE,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 201,
    }));
    expect(prismaMock.comment.findMany.mock.calls[0][0]).not.toHaveProperty('cursor');
    const body = res.json();
    expect(body.items).toHaveLength(200);
    expect(body.items[0]).toMatchObject({ id: 'id-0', authorAlias: 'Bold River', likes: 0, liked: false, parentId: null });
    expect(body.nextCursor).toBe('id-199');
    expect(body.pollFrom).toBe('2026-12-06T09:59:30.000Z');
  });

  it('goes on after a cursor', async () => {
    await getComments(`?cursor=${TARGET}`);
    expect(prismaMock.comment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      cursor: { id: TARGET }, skip: 1, take: 201,
    }));
  });

  it('returns only the comments since a time, with no next page when they fit', async () => {
    prismaMock.comment.findMany.mockResolvedValue([row('new-1', '2026-12-06T09:59:50Z')]);
    const res = await getComments('?since=2026-12-06T09:59:00.000Z');
    expect(prismaMock.comment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ...VISIBLE_WHERE, createdAt: { gte: new Date('2026-12-06T09:59:00.000Z') } },
    }));
    expect(res.json()).toMatchObject({ nextCursor: null, items: [expect.objectContaining({ id: 'new-1' })] });
  });

  it('refuses a cursor that is not a comment id or a time that is not a time', async () => {
    expect((await getComments('?cursor=abc')).statusCode).toBe(400);
    expect((await getComments('?since=yesterday')).statusCode).toBe(400);
    expect(prismaMock.comment.findMany).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run tests/validation.test.ts tests/commentThreads.test.ts`
Expected: FAIL. `commentListQuerySchema` is not exported, the query is still `take: 200` with a single `orderBy`, and there is no `nextCursor` or `pollFrom`.

- [ ] **Step 3: Implement the paged, since-aware list**

- Parse `req.query` with `commentListQuerySchema` first in the handler. On failure, return 400 `errorShape('validation_error', <first issue message>)`.
- Take `asOf = Date.now()` just before `findMany`. Add `...(since ? { createdAt: { gte: new Date(since) } } : {})` to `where`; with no `since`, `where` stays exactly as today.
- Query with `orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]`, `take: COMMENT_PAGE + 1`, and `...(cursor ? { cursor: { id: cursor }, skip: 1 } : {})`.
- Map the first `COMMENT_PAGE` rows as today.
- Return `nextCursor` (the last mapped id when a 201st row came back, otherwise `null`) and `pollFrom: new Date(asOf - POLL_OVERLAP_MS).toISOString()`.
- `COMMENT_PAGE = 200` and `POLL_OVERLAP_MS = 30_000` are module constants in `confessions.ts`.

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx vitest run tests/validation.test.ts tests/commentThreads.test.ts tests/confessionCommentsAccess.test.ts`
Expected: PASS, including the existing `hides replies whose comment was removed`, which pins today's `where`.

### Task 4: The app's comment client and the live poller

**Files:**
- Modify: `apps/miniapp/src/api.ts` (`loadComments`, `ServerReason`, `problem`, `failureNote`, new `COMMENT_MAX`)
- Create: `apps/miniapp/src/commentPoll.ts`
- Test: `tests/commentApi.test.ts`. Create: `tests/commentPoll.test.ts`.

**Interfaces:**
- Consumes: Task 3's HTTP answer.
- Produces:
  ```ts
  // api.ts
  export const COMMENT_MAX = 2000;
  export async function loadComments(confessionId: string, since?: string):
    Promise<{ items: CommentItem[]; viewerIsAuthor: boolean; pollFrom: string | null }>;
  export function failureNote(cause: unknown, fallback: string, byCode?: Record<string, string>): string;

  // commentPoll.ts
  export interface CommentPoll { poke(): void; stop(): void }
  export function startCommentPoll(options: {
    pollFrom: string;
    load: (since: string) => Promise<{ items: CommentItem[]; pollFrom: string | null }>;
    onItems: (items: CommentItem[]) => void;
    everyMs: number;
    visible: () => boolean;
  }): CommentPoll;
  ```
- **`loadComments`**
  - With `since`, the first request is `?since=<encodeURIComponent(since)>`.
  - It follows `nextCursor` with `?cursor=` alone until the cursor is null, missing or repeats.
  - It returns every page's items in order, `viewerIsAuthor` and `pollFrom` from the first page. `pollFrom` is `null` when the server sends none.
  - A failed page rejects the whole call.
- **`failureNote`** returns `byCode[code]` for a server refusal whose `error.code` it knows, otherwise the server's message, otherwise `fallback`. `ServerReason` carries `code`.
- **`startCommentPoll`**
  - Calls `load(pollFrom)` every `everyMs` while `visible()`, and never runs two loads at once.
  - `poke()` runs a load at once (synchronously starts it) when the app is visible and nothing is running.
  - After an answer, it moves `pollFrom` to the answer's `pollFrom` (keeping the old one when that is `null`) and calls `onItems` when there are items.
  - A rejected load keeps `pollFrom`, and polling goes on.
  - After `stop()` no load starts and `onItems` is never called, even for a load already in flight.
  - It uses the global `setInterval`/`clearInterval`, not `window.*`, so it runs under Vitest's node environment.

- [ ] **Step 1: Write the failing tests**

In `tests/commentApi.test.ts`, import `COMMENT_MAX` and `COMMENT_MAX_LENGTH` from `@dbu/types`, and add a helper `raw(id)` that returns a server item: `{ id, content: 'Hi', createdAt: '2026-12-06T09:00:00.000Z', authorAlias: 'Bold River', mine: false, asConfessor: false, parentId: null, replyToId: null, likes: 0, liked: false }`. Then add:
```ts
it('keeps the same length limit as the server', () => {
  expect(COMMENT_MAX).toBe(COMMENT_MAX_LENGTH);
});

it('loads every page and starts live checks from the first answer', async () => {
  const page = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(page({ items: [raw('c-1')], viewerIsAuthor: true, nextCursor: 'c-1', pollFrom: '2026-12-06T09:59:30.000Z' }))
    .mockResolvedValueOnce(page({ items: [raw('c-2')], viewerIsAuthor: true, nextCursor: null, pollFrom: '2026-12-06T09:59:31.000Z' }));
  vi.stubGlobal('fetch', fetchMock);

  const result = await loadComments('conf-1');
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/confessions/conf-1/comments',
    '/api/v1/confessions/conf-1/comments?cursor=c-1',
  ]);
  expect(result.items.map((item) => item.id)).toEqual(['c-1', 'c-2']);
  expect(result).toMatchObject({ viewerIsAuthor: true, pollFrom: '2026-12-06T09:59:30.000Z' });
});

it('asks only for comments since the last check', async () => {
  const fetchMock = respond({ items: [raw('c-3')], viewerIsAuthor: false, nextCursor: null, pollFrom: '2026-12-06T10:00:05.000Z' });
  const result = await loadComments('conf-1', '2026-12-06T09:59:30.000Z');
  expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/confessions/conf-1/comments?since=2026-12-06T09%3A59%3A30.000Z');
  expect(result.pollFrom).toBe('2026-12-06T10:00:05.000Z');
});

it('stops when the server repeats a page', async () => {
  const fetchMock = respond({ items: [raw('c-1')], viewerIsAuthor: false, nextCursor: 'c-1', pollFrom: 'P' });
  await loadComments('conf-1');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('treats an older server answer as one page with no live checks', async () => {
  const fetchMock = respond({ items: [raw('c-1')] });
  const result = await loadComments('conf-1');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(result.pollFrom).toBeNull();
});

it("uses the app's own words for a refusal it knows by code", async () => {
  respond({ error: { code: 'comment_rate_limited', message: "You're commenting very fast. Wait a moment, then send it again." } }, 429);
  const cause = await postComment('conf-1', { content: 'Hi' }).catch((error: unknown) => error);
  expect(failureNote(cause, 'Failed', { comment_rate_limited: 'በጣም በፍጥነት' })).toBe('በጣም በፍጥነት');
  expect(failureNote(cause, 'Failed')).toBe("You're commenting very fast. Wait a moment, then send it again.");
});
```

Create `tests/commentPoll.test.ts`. It uses fake timers (`beforeEach(() => vi.useFakeTimers())`, `afterEach(() => vi.useRealTimers())`) and the helper `answer(pollFrom: string | null, ids: string[] = [])`, which returns `{ pollFrom, items: ids.map((id) => ({ id, content: id, createdAt: 'just now' })) }`:
```ts
it('checks every 5 seconds from where the server said', async () => {
  const load = vi.fn().mockResolvedValueOnce(answer('P2', ['c-9'])).mockResolvedValue(answer('P3'));
  const onItems = vi.fn();
  startCommentPoll({ pollFrom: 'P1', load, onItems, everyMs: 5000, visible: () => true });
  await vi.advanceTimersByTimeAsync(4999);
  expect(load).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(load).toHaveBeenLastCalledWith('P1');
  expect(onItems).toHaveBeenCalledWith([expect.objectContaining({ id: 'c-9' })]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(load).toHaveBeenLastCalledWith('P2');
  expect(onItems).toHaveBeenCalledTimes(1);
});

it('does not check while the app is hidden', async () => {
  const load = vi.fn().mockResolvedValue(answer('P2'));
  startCommentPoll({ pollFrom: 'P1', load, onItems: vi.fn(), everyMs: 5000, visible: () => false });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(load).not.toHaveBeenCalled();
});

it('checks at once when poked while visible', () => {
  let visible = false;
  const load = vi.fn().mockResolvedValue(answer('P2'));
  const poll = startCommentPoll({ pollFrom: 'P1', load, onItems: vi.fn(), everyMs: 5000, visible: () => visible });
  poll.poke();
  expect(load).not.toHaveBeenCalled();
  visible = true;
  poll.poke();
  expect(load).toHaveBeenCalledWith('P1');
});

it('never runs two checks at once', async () => {
  let finish!: (value: ReturnType<typeof answer>) => void;
  const load = vi.fn()
    .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValue(answer('P3'));
  const poll = startCommentPoll({ pollFrom: 'P1', load, onItems: vi.fn(), everyMs: 5000, visible: () => true });
  await vi.advanceTimersByTimeAsync(15_000);
  poll.poke();
  expect(load).toHaveBeenCalledTimes(1);
  finish(answer('P2'));
  await vi.advanceTimersByTimeAsync(5000);
  expect(load).toHaveBeenCalledTimes(2);
  expect(load).toHaveBeenLastCalledWith('P2');
});

it('keeps its place when a check fails', async () => {
  const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(answer('P2'));
  startCommentPoll({ pollFrom: 'P1', load, onItems: vi.fn(), everyMs: 5000, visible: () => true });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(load.mock.calls.map(([since]) => since)).toEqual(['P1', 'P1']);
});

it('stops for good, even with a check in flight', async () => {
  let finish!: (value: ReturnType<typeof answer>) => void;
  const load = vi.fn().mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const onItems = vi.fn();
  const poll = startCommentPoll({ pollFrom: 'P1', load, onItems, everyMs: 5000, visible: () => true });
  await vi.advanceTimersByTimeAsync(5000);
  poll.stop();
  finish(answer('P2', ['late']));
  await vi.advanceTimersByTimeAsync(20_000);
  poll.poke();
  expect(onItems).not.toHaveBeenCalled();
  expect(load).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run tests/commentApi.test.ts tests/commentPoll.test.ts`
Expected: FAIL. `COMMENT_MAX` and `commentPoll.ts` don't exist, `loadComments` makes one request and has no `pollFrom`, and `failureNote` ignores codes.

- [ ] **Step 3: Implement the client and the poller**

Implement `COMMENT_MAX`, the paging loop in `loadComments`, `code` on `ServerReason` (read from `body.error.code` in `problem`), `failureNote`'s `byCode`, and `startCommentPoll`, as the Interfaces block says.

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx vitest run tests/commentApi.test.ts tests/commentPoll.test.ts`
Expected: PASS, including the existing `treats an older server answer as no Author and no likes`.

### Task 5: Thread helpers: merging, the thread window and the reading position

**Files:**
- Modify: `apps/miniapp/src/commentThread.ts`
- Create: `apps/miniapp/src/readingPosition.ts`
- Test: `tests/commentThread.test.ts`. Create: `tests/readingPosition.test.ts`.

**Interfaces:**
- Produces:
  ```ts
  // commentThread.ts
  export const THREADS_SHOWN = 20;
  /** Threads in the sheet's order, holding the original items. Under "Most relevant" a comment ranks by its
   *  likes in `rankLikes` (taken when the list loaded or the sort changed); one missing from it ranks first. */
  export function orderThreads(items: CommentItem[], sort: ThreadSort, rankLikes: Record<string, number>): CommentThread[];
  /** `items` plus the comments of `incoming` it doesn't have, appended in their order; `items` itself when nothing is new. */
  export function mergeArrivals(items: CommentItem[], incoming: CommentItem[]): { items: CommentItem[]; added: CommentItem[] };
  /** How many threads to show after the order changed from `before` to `after` (thread ids in display order), so no
   *  thread that was on screen moves behind "View more comments". When nothing was hidden, nothing becomes hidden. */
  export function growWindow(shown: number, before: string[], after: string[]): number;
  /** The window size that includes `threadId`; unchanged when it is already shown or not in `order`. */
  export function revealThread(shown: number, order: string[], threadId: string): number;

  // readingPosition.ts
  export interface ScrollBox {
    scrollTop: number;
    getBoundingClientRect(): { top: number };
    querySelectorAll(selector: string): ArrayLike<{ id: string; getBoundingClientRect(): { top: number; bottom: number } }>;
  }
  /** Remembers where the first comment on screen sits. The returned function, called once a change is on screen,
   *  scrolls by however far that comment moved. At the very top it does nothing, so new comments come into view. */
  export function holdReadingPosition(box: ScrollBox | null): () => void;
  ```
- `orderThreads` is the body of today's `threads` memo in `CommentsSheet.tsx:289-299`, moved here unchanged.
- **`growWindow`**
  - If `before.length <= shown`, return `max(shown, after.length)`.
  - Otherwise return `max(shown, 1 + the last index in after of any id from before.slice(0, shown))`.
- **`holdReadingPosition`**
  - Selects rows with `article[id^="comment-"]`. The anchor is the first row whose `bottom` is below the box's `top`.
  - On restore it finds the row with the same `id` again and adds the change in its `top` to `scrollTop`.
  - It does nothing when `box` is null, `scrollTop <= 0`, or the row is gone.

- [ ] **Step 1: Write the failing tests**

In `tests/commentThread.test.ts`, which already has the `comment(id, extra)` helper:
```ts
describe('live arrivals', () => {
  it('ranks comments that came after the ranking first under most relevant', () => {
    const threads = orderThreads([comment('a', { likes: 9 }), comment('b', { likes: 1 }), comment('new')], 'relevant', { a: 9, b: 1 });
    expect(threads.map((thread) => thread.comment.id)).toEqual(['new', 'a', 'b']);
  });

  it('ranks by the likes counted at ranking time but shows the real count', () => {
    const threads = orderThreads([comment('a', { likes: 50 }), comment('b', { likes: 1 })], 'relevant', { a: 0, b: 1 });
    expect(threads.map((thread) => thread.comment.id)).toEqual(['b', 'a']);
    expect(threads[1].comment.likes).toBe(50);
  });

  it('appends new comments and reports them', () => {
    const merged = mergeArrivals([comment('a'), comment('b')], [comment('b'), comment('c'), comment('r', { parentId: 'a' })]);
    expect(merged.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'r']);
    expect(merged.added.map((item) => item.id)).toEqual(['c', 'r']);
  });

  it('ignores a comment the list already has', () => {
    const list = [comment('a'), comment('mine-1', { mine: true })];
    const merged = mergeArrivals(list, [comment('mine-1', { mine: true })]);
    expect(merged.items).toBe(list);
    expect(merged.added).toEqual([]);
  });

  const thirty = Array.from({ length: 30 }, (_, i) => `t${i}`);

  it('keeps every thread on screen when new ones sort above them', () => {
    expect(growWindow(20, thirty, ['n1', 'n2', ...thirty])).toBe(22);
  });

  it('does not grow for new threads that sort behind the window', () => {
    expect(growWindow(20, thirty, [...thirty, 'n1'])).toBe(20);
  });

  it('shows a new thread when nothing was hidden', () => {
    const twenty = thirty.slice(0, 20);
    expect(growWindow(20, twenty, [...twenty, 'n1'])).toBe(21);
  });

  it('reveals a thread past the window', () => {
    const forty = Array.from({ length: 40 }, (_, i) => `t${i}`);
    expect(revealThread(20, forty, 't34')).toBe(35);
    expect(revealThread(20, forty, 't3')).toBe(20);
    expect(revealThread(20, forty, 'gone')).toBe(20);
  });
});
```

Create `tests/readingPosition.test.ts`. Its fake box has `getBoundingClientRect: () => ({ top: 100 })`, and its `querySelectorAll` returns `state.rows` mapped to `{ id, getBoundingClientRect: () => ({ top, bottom: top + 60 }) }`, so a test can swap `state.rows` between hold and restore:
```ts
it('scrolls by however far the first comment on screen moved', () => {
  const { list, state } = box(300, [{ id: 'comment-a', top: 20 }, { id: 'comment-b', top: 90 }]);
  const restore = holdReadingPosition(list);
  state.rows = [{ id: 'comment-new', top: 20 }, { id: 'comment-a', top: 100 }, { id: 'comment-b', top: 170 }];
  restore();
  expect(list.scrollTop).toBe(380);
});

it('lets new comments come into view at the very top', () => {
  const { list, state } = box(0, [{ id: 'comment-a', top: 100 }]);
  const restore = holdReadingPosition(list);
  state.rows = [{ id: 'comment-new', top: 100 }, { id: 'comment-a', top: 160 }];
  restore();
  expect(list.scrollTop).toBe(0);
});

it('leaves the list alone when the comment it held is gone', () => {
  const { list, state } = box(300, [{ id: 'comment-a', top: 90 }]);
  const restore = holdReadingPosition(list);
  state.rows = [{ id: 'comment-b', top: 170 }];
  restore();
  expect(list.scrollTop).toBe(300);
});

it('does nothing without a list', () => {
  expect(() => holdReadingPosition(null)()).not.toThrow();
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx vitest run tests/commentThread.test.ts tests/readingPosition.test.ts`
Expected: FAIL. The new exports and `readingPosition.ts` don't exist.

- [ ] **Step 3: Implement the helpers** as the Interfaces block says.

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx vitest run tests/commentThread.test.ts tests/readingPosition.test.ts`
Expected: PASS.

### Task 6: The live comment sheet

**Files:**
- Modify: `apps/miniapp/src/components/CommentsSheet.tsx`
- Modify: `apps/miniapp/src/comments.css`
- Modify: `README.md` ("### Comments and replies")

**Interfaces:**
- Consumes from Task 4: `COMMENT_MAX`, `loadComments(id, since?)`, `failureNote(cause, fallback, byCode)` and `startCommentPoll`.
- Consumes from Task 5: `THREADS_SHOWN`, `orderThreads`, `mergeArrivals`, `growWindow`, `revealThread` and `holdReadingPosition`.

Vitest can't render the sheet (node environment, no DOM). Its decisions live in the helpers that Tasks 4 and 5 test, so this task is wiring. Typecheck, the full suite, both builds and a read-only API check verify it.

- [ ] **Step 1: One writer for the list**

Async callbacks (send, delete, live checks) must change the latest list, never a stale render's `items`. Today `send` and `confirmDelete` build `next` from the render's `items` after an `await`. With live checks, that would drop comments that arrived during the `await`.

- Keep `itemsRef` in step with the list, and mirror `sort` and `rankLikes` into `sortRef` and `rankRef`.
- Add a local `const order = (list: CommentItem[]) => orderThreads(list, sortRef.current, rankRef.current).map((thread) => thread.comment.id)`.
- Add `commitItems(change: (prev: CommentItem[]) => CommentItem[])`. It:
  - computes `next = change(itemsRef.current)` and returns early when `next === itemsRef.current`;
  - sets the ref and the state;
  - calls `setShown((n) => growWindow(n, order(prev), order(next)))`;
  - calls `onCount(next.length)` when the length changed.
- The initial loads (demo and live) only set the ref and the state. They don't count or grow the window.
- `patchItem`, `confirmDelete` and `send` go through `commitItems`.
- `send` commits `(prev) => mergeArrivals(prev, [saved]).items`, so if a live check brought the same comment first, there is still one copy.

- [ ] **Step 2: The thread window**

- Add `const [shown, setShown] = useState(THREADS_SHOWN)`.
- The `threads` memo becomes `orderThreads(items, sort, rankLikes)`. Render `threads.slice(0, shown)`.
- After the threads, when `threads.length > shown`, render `<button type="button" className="cmt-more-threads">{t.moreComments}</button>`. It adds `THREADS_SHOWN` to `shown`.
- `changeSort` resets `shown` to `THREADS_SHOWN`.
- The linked-comment focus effect and `send` call `setShown((n) => revealThread(n, order(itemsRef.current), threadId))` before they scroll, so a linked or just-posted comment past the window is on screen. `threadId` is the comment's `parentId ?? id`.

- [ ] **Step 3: Live checks**

- After a successful live load, keep `pollFromRef.current = result.pollFrom`.
- A new effect keyed on `[confession.id, demo, loading]` starts `startCommentPoll` when `!demo && !loading && pollFromRef.current`, with:
  - `everyMs: 5000`;
  - `visible: () => document.visibilityState === 'visible'`;
  - `load: (since) => loadComments(confession.id, since)`;
  - the arrivals handler as `onItems`.
- It also adds a `visibilitychange` listener that pokes when visible. Cleanup stops the poll and removes the listener.
- **The arrivals handler**
  - `const { added } = mergeArrivals(itemsRef.current, incoming)`; return when `added` is empty.
  - `const restore = holdReadingPosition(listRef.current)`. `listRef` sits on the `.sheet-body.comment-body` element.
  - `commitItems((prev) => mergeArrivals(prev, added).items)`.
  - Mark the added ids that aren't `mine` as fresh for 2.6 s.
  - Put `restore` in `restoreRef`. A `useLayoutEffect` keyed on `items` calls it and clears it.
- **Fresh highlight.** Use `useState<Record<string, true>>`. Its timers go in `focusTimers`, which are already cleared on unmount. A row is `highlighted` when `highlightId === item.id || freshIds[item.id]`, which reuses the existing soft highlight.

- [ ] **Step 4: Limits and copy**

- Replace `MAX_COMMENT = 600` with `COMMENT_MAX` from `../api`: the composer `maxLength`, the counter and the edit box.
- `send`'s catch becomes `setNote(failureNote(cause, t.failed, { comment_rate_limited: t.tooFast }))`.
- Copy:
  - en `moreComments: 'View more comments'`, `tooFast: "You're commenting very fast. Wait a moment, then send it again."`
  - am `moreComments: 'ተጨማሪ አስተያየቶችን ይመልከቱ'`, `tooFast: 'በጣም በፍጥነት አስተያየት እየሰጡ ነው። ትንሽ ቆይተው እንደገና ይላኩ።'`
- Edit the Amharic lines with a node script that checks each anchor matches exactly once.

- [ ] **Step 5: CSS**

- Add `.cmt-more-threads` to `comments.css`: a full-width, quiet button in the `.cmt-view-more` colors, at least 40px tall, with the same `:focus-visible` outline.
- Set `overflow-anchor: none` on `.comment-sheet .comment-body`. Without it, the browser's own scroll anchoring (Android, desktop) and `holdReadingPosition` could both move the list.

- [ ] **Step 6: README**

In "### Comments and replies", say:
- New comments and replies appear while the comments are open. The app checks every 5 s, only while the sheet is open and on screen.
- Every comment loads, shown 20 threads at a time with "View more comments".
- Comments can be up to 2,000 characters in the app and the bot.
- More than 15 comments a minute from one account are refused, with the message above.

- [ ] **Step 7: Verify**

Run: `npm run typecheck`
Expected: no errors.
Run: `npx vitest run`
Expected: every suite passes.
Run: `npm run build:api` then `npm run build`
Expected: both finish without errors.
Optional: if the owner's local API on port 4000 already runs the new code, check it read-only. The local `.env` points at the production database, so use GET only and never restart the owner's processes.
- GET `/api/v1/confessions/<published id>/comments`.
- Then `?since=<its pollFrom>`, then `?cursor=<an item id>`.
- Expected: `pollFrom` 30 s behind now, and `nextCursor` null for a thread under 200 comments.

### Task 7: Ship

- [ ] Run the final self-review over the whole change, against this plan and the spec, as superpowers:executing-plans describes.
- [ ] **Commit.** Ask the owner first with AskUserQuestion. Then commit only these files, from a clean copy, as the shared-tree memory note describes:
  - `packages/types/src/index.ts`, `packages/validation/src/index.ts`, `prisma/schema.prisma`
  - `apps/api/src/routes/confessions.ts`, `apps/bot/src/index.ts`
  - `apps/miniapp/src/api.ts`, `apps/miniapp/src/commentPoll.ts`, `apps/miniapp/src/commentThread.ts`, `apps/miniapp/src/readingPosition.ts`
  - `apps/miniapp/src/components/CommentsSheet.tsx`, `apps/miniapp/src/comments.css`, `README.md`
  - the changed and new tests, the spec, this plan, and the copy-built `api/index.mjs`
- [ ] **Deploy** only after a separate yes: `PORT=4519 npm run deploy`. Afterwards, check production read-only: GET a published confession's comments with and without `since`, and expect `nextCursor` and `pollFrom`.
- [ ] **Push** only after a separate yes.
