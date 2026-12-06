# Auto-post Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins approve every confession unless they switch Auto-post on in the staff console; it starts Off.

**Architecture:** One setting row (`bot_menu_settings`, id `publishing`) read by a shared helper in `@dbu/database`. The API submit route and the bot ask that helper on each post and either publish (today's path) or create a waiting post under the same lock and posting limits. The console gets an admin-only Auto-post section; the Mini App reads the mode for its wording and refreshes "My confessions" from the server.

**Tech Stack:** Fastify 4, Prisma 5.22 (raw SQL for the setting), Telegraf, React 18 + Vite, Vitest with a mocked `@dbu/database`.

**Spec:** `docs/superpowers/specs/2026-12-06-auto-post-switch-design.md`

## Global Constraints

- Setting: row id `publishing` in `bot_menu_settings`, config `{"autoPublish": boolean}`. Missing row, bad JSON, wrong type, or a failed read all mean **Off**.
- Off: every post from the bot and the Mini App is `pending` with no number. On: verified Telegram posts publish at once. Browser posts are always `pending` and never per-author limited.
- Posting limits stay `burst 3 / 10 min`, `daily 10 / 24 h`, checked while holding `CONFESSION_NUMBER_LOCK`, in both modes.
- Only `admin` and `super_admin` change the switch. Audit `action` is `auto_publish_on` / `auto_publish_off`, with `entity` and `entityId` both `publishing`.
- Every new user-facing string has English and Amharic; new Amharic copy says ምስጢር for "confession".
- Tests use made-up Telegram IDs (2001, 7001). The owner's ID and email never appear.
- Git: stage files by name, never `git add -A`; run `git log -3` and `git status` first (Copilot commits in this folder). Use the uppercase `C:` path.

## Review Focus

1. Saved config `{"autoPublish":"yes"}` or `null` → treated as Off (Task 1 test `ignores a setting that is not exactly true`).
2. A bot review screen shown while On, confirmed after an admin turned it Off → the post waits (Task 4 test `decides at the moment of sending, not when the review was shown`).
3. `GET /confessions/mine` → only the caller's posts (Task 3 test asserts `where: { authorId: 'user-1' }`).
4. A moderator following a `?section=autopost` link → cannot open it (Task 5 `canOpenSection` test).
5. The Mini App can't load the setting → the composer says "Send for review" (Task 6 test `reads Auto-post as off when the server can't be reached`).

---

### Task 1: Setting reader and waiting posts in `@dbu/database`

**Files:**
- Modify: `packages/database/src/index.ts`
- Test: `tests/automaticPublication.test.ts` (give the mocked `PrismaClient` a `$queryRaw = state.setting`)

**Interfaces:**
- Produces: `readAutoPublish(): Promise<boolean>`; `createPendingConfession(input: Pick<Prisma.ConfessionUncheckedCreateInput, 'id'|'content'|'language'|'authorId'|'categoryId'>): Promise<{ confession: Confession }>`; `PUBLISHING_SETTING_ID = 'publishing'`. `nextConfessionNumber` and `createPublishedConfession` keep their signatures and share a private `takePostingLock(tx)`.

- [ ] **Step 1: Write the failing tests** in a new `describe('Auto-post setting and waiting posts')`:
  - `reads Auto-post as off when nothing has been saved`: `state.setting` resolves `[]` → `readAutoPublish()` is `false`, and the SQL text contains `bot_menu_settings`.
  - `reads Auto-post as on when the saved setting says so`: `[{ config: { autoPublish: true } }]` → `true`.
  - `ignores a setting that is not exactly true`: `[{ config: { autoPublish: 'yes' } }]` and `[{ config: null }]` → `false`.
  - `treats an unreadable setting as off`: `state.setting` rejects → `false`.
  - `creates a waiting confession without a number, under the posting lock`: `createPendingConfession(NEW_POST)` → `state.order` equals `['lock', 'recent posts']`, `state.aggregate` not called, `state.create` called with `{ data: { ...NEW_POST, status: 'pending' } }`.
  - `holds back a waiting confession past the burst limit`: `state.recent` returns three posts from 1, 2 and 3 minutes ago → rejects `toMatchObject({ name: 'PostingLimitError', limit: 'burst' })`, `state.create` not called.
- [ ] **Step 2: Run** `npx vitest run tests/automaticPublication.test.ts`. Expected: the six new tests FAIL (`readAutoPublish` / `createPendingConfession` not exported).
- [ ] **Step 3: Implement** both functions. `readAutoPublish` runs `prisma.$queryRaw` ``SELECT config FROM bot_menu_settings WHERE id = ${PUBLISHING_SETTING_ID} LIMIT 1``, returns `config?.autoPublish === true`, and on a thrown error logs `console.warn('[database] Could not read the Auto-post setting; treating it as off: …')` and returns `false`. `createPendingConfession` mirrors `createPublishedConfession`: lock, limits when `authorId`, then `create` with `status: 'pending'`.
- [ ] **Step 4: Run** the same command. Expected: all tests in the file PASS.

### Task 2: Staff API to read and flip the switch

**Files:**
- Modify: `apps/api/src/routes/staff.ts`
- Test: `tests/staffPublishing.test.ts` (new; same setup as `tests/staffBotMenu.test.ts`, with `readAutoPublish` added to the `@dbu/database` mock)

**Interfaces:**
- Consumes: `readAutoPublish`, `PUBLISHING_SETTING_ID` (Task 1).
- Produces: `GET /api/v1/staff/publishing` → `{ autoPublish: boolean }` (any active staff: `activeAdmin(req, reply)`); `PUT /api/v1/staff/publishing` with body `{ autoPublish: boolean }` → `{ ok: true, autoPublish }` (admins: `activeAdmin(req, reply, false, true)`).

- [ ] **Step 1: Write the failing tests**:
  - `shows staff whether Auto-post is on`: `readAutoPublish` resolves `false` → 200, `{ autoPublish: false }`.
  - `lets an admin turn Auto-post on and records who did it`: PUT `{ autoPublish: true }` → 200 `{ ok: true, autoPublish: true }`; `tx.$executeRaw` SQL contains `bot_menu_settings` and its values include `'publishing'` and `'{"autoPublish":true}'`; `tx.auditLog.create` called with `{ data: { adminId: 'admin-1', action: 'auto_publish_on', entity: 'publishing', entityId: 'publishing' } }`.
  - `records turning it off as its own action`: PUT `{ autoPublish: false }` → audit `action: 'auto_publish_off'`.
  - `asks for admin rights before changing it`: after a PUT, `activeAdmin` was called with `(expect.anything(), expect.anything(), false, true)`.
  - `accepts only on or off`: PUT `{ autoPublish: 'yes' }` → 400 with `error.code` `validation_error`, `tx.$executeRaw` not called.
- [ ] **Step 2: Run** `npx vitest run tests/staffPublishing.test.ts`. Expected: FAIL with 404s.
- [ ] **Step 3: Implement** both routes next to `/bot-menu`, using the same upsert shape (`INSERT … ON CONFLICT (id) DO UPDATE`) and audit write in one transaction. The 400 message: `Choose on or off.`
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 3: Submit route follows the switch; settings and "mine" for the Mini App

**Files:**
- Modify: `apps/api/src/routes/confessions.ts`, `apps/api/src/notify.ts` (`notifyReceived` gets back its review text from before `3e0d198`, verbatim)
- Test: `tests/autoPostSubmit.test.ts` (new; mocks as in `tests/background.test.ts`, plus `readAutoPublish`, `createPendingConfession`, `confession.findMany`); `tests/notifyReplies.test.ts` (one test); add `readAutoPublish: vi.fn(async () => true)` and `createPendingConfession: vi.fn()` to the `@dbu/database` mocks of `tests/background.test.ts` and `tests/media.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces: `GET /api/v1/confessions/settings` → `{ autoPublish: boolean }` with `cache-control: no-store`; `GET /api/v1/confessions/mine` → `{ items: Array<{ id: string; status: string; confessionNumber: number | null }> }` (401 without an identity; `[]` items when the account has never posted).

- [ ] **Step 1: Write the failing tests**:
  - `holds a Telegram user's confession for approval while Auto-post is off`: `readAutoPublish` → `false`; POST with `x-telegram-init-data: tg:2001` → 201 with `{ status: 'pending', confessionNumber: null }`; `createPendingConfession` called with `expect.objectContaining({ authorId: 'user-1' })`; `createPublishedConfession`, `notifyNewConfessionToUsers`, `notifyPublished` not called; `notifyReceived` called with `{ telegramId: 2001n, language: 'en' }`; `notifyAdminsNewSubmission` called with `{ confessionId: expect.any(String), source: 'miniapp' }`.
  - `publishes a Telegram user's confession at once while Auto-post is on`: `readAutoPublish` → `true` → `createPublishedConfession` called, `createPendingConfession` not.
  - `keeps a browser visitor's confession waiting even while Auto-post is on`: `readAutoPublish` → `true`, `x-anonymous-id` → `prisma.confession.create` called with `expect.objectContaining({ data: expect.objectContaining({ status: 'pending' }) })`.
  - `applies the posting limit while Auto-post is off`: `createPendingConfession` rejects with a `PostingLimitError`-shaped error (`name`, `limit: 'burst'`, `max: 3`, `minutes: 10`) → 429, `error.code` `too_many_posts`.
  - `tells the app whether Auto-post is on`: GET `/settings` → 200 `{ autoPublish: false }`.
  - `lists the statuses of the caller's own confessions only`: `user.findUnique` → `{ id: 'user-1' }`, `confession.findMany` → one row → 200 `{ items: [{ id: 'c-1', status: 'published', confessionNumber: 12 }] }`; `findMany` called with `expect.objectContaining({ where: { authorId: 'user-1' }, take: 100 })`.
  - `asks who is asking before listing anything`: GET `/mine` with no identity headers → 401.
  - In `tests/notifyReplies.test.ts`, `tells the author their confession waits for review`: `notifyReceived({ telegramId: 123n, language: 'en' })` sends text containing `Submission received` and `reviewed before publication`.
- [ ] **Step 2: Run** `npx vitest run tests/autoPostSubmit.test.ts tests/notifyReplies.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** In POST `/`, after the browser branch: `if (!(await readAutoPublish()))` → `createPendingConfession(fields)`, then `inBackground(notifyReceived(...))` and `inBackground(notifyAdminsNewSubmission({ confessionId, source: 'miniapp' }))`, then reply 201 like the browser branch. The existing `catch` already turns posting limits into 429. Add the two GET routes.
- [ ] **Step 4: Run** `npx vitest run tests/autoPostSubmit.test.ts tests/notifyReplies.test.ts tests/background.test.ts tests/media.test.ts`. Expected: PASS.

### Task 4: Bot follows the switch

**Files:**
- Modify: `apps/bot/src/index.ts`, `apps/api/src/routes/telegram.ts`
- Test: `tests/botButtons.test.ts` (add `readAutoPublish` defaulting to `true` and `createPendingConfession` to its mock; new `describe('Auto-post off')`), `tests/botSubmission.test.ts` (add the same two mock entries), `tests/telegramWebhook.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces: `BotOptions.onConfessionSubmitted?: (confessionId: string) => void | Promise<void>`, called after a waiting post is created. Strings: `buttons.submitForReview` = `'✅ Submit for review'` / `'✅ ለግምገማ አቅርብ'`; `toasts.alreadySent` = `'✅ Already sent'` / `'✅ አስቀድሞ ተልኳል'`; `received(ref)` = the pre-`3e0d198` EN/AM texts verbatim, where `ref` is the first 8 characters of the id, uppercased.

- [ ] **Step 1: Write the failing tests**:
  - `asks for review on the review screen while Auto-post is off`: `readAutoPublish` → `false`; after the category tap the first keyboard row is `[{ text: '✅ Submit for review', callback_data: 'confession:confirm:crush' }]`.
  - `holds the confession for approval and says so`: confirm while Off → `createPendingConfession` called with `{ content: DRAFT, language: 'en', authorId: 'user-1', categoryId: 'cat-crush' }`; `createPublishedConfession` not called; `onConfessionSubmitted` called with the new id; `onConfessionPublished` not called; the shown text contains `Submission received` and `reviewed before publication`.
  - `decides at the moment of sending, not when the review was shown`: `readAutoPublish` returns `true` for the review screen, then `false` for the confirm → `createPendingConfession` called.
  - `shows the Auto-post state in the staff console`: `readAutoPublish` → `false`, `/admin` → text contains `Auto-post: *Off*`, keyboard's last row is `[{ text: '🧑‍💼 Staff accounts', url: section('staff') }, { text: '⏸ Auto-post · Off', url: section('autopost') }]`. Update the existing exact-keyboard test to `⚡ Auto-post · On`, since its default is `true`.
  - Update the two `'✅ Already published'` expectations to `'✅ Already sent'`.
  - In `tests/telegramWebhook.test.ts`, `alerts admins about a confession the bot holds for review`: the options passed to `createBot` include `onConfessionSubmitted`; calling it with `'c-9'` calls `notifyAdminsNewSubmission({ confessionId: 'c-9', source: 'bot' })`.
- [ ] **Step 2: Run** `npx vitest run tests/botButtons.test.ts tests/botSubmission.test.ts tests/telegramWebhook.test.ts`. Expected: the new and updated tests FAIL.
- [ ] **Step 3: Implement.**
  - `submitDraft` reads the setting first and branches; a waiting post is announced through `onConfessionSubmitted` and confirmed with `received`, and the keyboard is `submittedKeyboard(lang, null)`, whose open button falls back to the app's home.
  - The category action reads the setting and passes it to `reviewKeyboard(lang, slug, autoPublish)`.
  - `staffConsole` shows the state.
  - The welcome and privacy lines become true in both modes. EN: `Admins check confessions and remove anything that breaks the rules.` AM: `አስተዳዳሪዎች ምስጢሮችን ይመለከታሉ፤ ህግ የሚጥሱትን ያስወግዳሉ።`
  - `telegram.ts` wires `onConfessionSubmitted` to `inBackground(notifyAdminsNewSubmission({ confessionId, source: 'bot' }))`.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 5: Staff console Auto-post section

**Files:**
- Create: `apps/admin/src/AutoPost.tsx`
- Modify: `apps/admin/src/consoleLinks.ts`, `apps/admin/src/icons.tsx`, `apps/admin/src/App.tsx` (nav group, labels, load and save, render, Queue line), `apps/admin/src/refresh.css`
- Test: `tests/consoleLinks.test.ts`, `tests/autoPostSection.test.ts` (new, rendered with `renderToStaticMarkup` like `RepliesSection`)

**Interfaces:**
- Consumes: Task 2 routes.
- Produces: `'autopost'` in `CONSOLE_SECTIONS` and in the `moderation` nav group (after `replies`). `AutoPostSection(props: { lang: 'en'|'am'; autoPublish: boolean | null; saving: boolean; error: string | null; onChange: (next: boolean) => void })`. `autoPostLine(autoPublish: boolean, lang: 'en'|'am'): string`.

- [ ] **Step 1: Write the failing tests**:
  - `canOpenSection('moderator', 'autopost')` is `false`; for `admin` and `super_admin` it is `true`. Add `'autopost'` to `BOT_SECTIONS`.
  - `shows Auto-post as off with a switch to turn it on`: `autoPublish: false` → markup contains `role="switch"`, `aria-checked="false"` and `Every confession waits for an admin to approve it`.
  - `shows Auto-post as on`: `aria-checked="true"`.
  - `holds the switch while saving`: `saving: true` → the switch has `disabled`.
  - `waits for the setting before showing a switch`: `autoPublish: null` → no `role="switch"`.
  - `autoPostLine(false, 'en')` is `'Auto-post is off: every confession waits here for approval.'`; `autoPostLine(true, 'en')` is `'Auto-post is on: Telegram posts go live at once; browser posts wait here.'`
- [ ] **Step 2: Run** `npx vitest run tests/consoleLinks.test.ts tests/autoPostSection.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `AutoPost.tsx` holds the section's copy in English and Amharic.
  - `App.tsx` loads `GET /staff/publishing` when the Queue or Auto-post section opens, and saves with `PUT`. If a save fails, it shows the error and the switch keeps its previous state.
  - The section shows `autoPostLine` under the Queue's waiting-time line.
- [ ] **Step 4: Run** the same command plus `npm run typecheck`. Expected: PASS, exit 0.

### Task 6: Mini App wording and "My confessions" statuses

**Files:**
- Create: `apps/miniapp/src/ownStatus.ts`
- Modify: `apps/miniapp/src/api.ts`, `apps/miniapp/src/storage.ts` (`updateOwnConfession` may patch `number`), `components/Composer.tsx`, `components/MyConfessions.tsx`, `components/PrivacySheet.tsx`, `heroConfig.ts`
- Test: `tests/submitConfession.test.ts`, `tests/ownStatus.test.ts` (new)

**Interfaces:**
- Consumes: Task 3 routes.
- Produces: `fetchPublishingSettings(): Promise<{ autoPublish: boolean }>`; `fetchMyConfessionStatuses(): Promise<ServerStatus[]>`; `mergeServerStatuses(local: OwnConfession[], server: ServerStatus[]): Array<{ id: string; patch: { status: OwnConfession['status']; number: number } }>` (only rows that change); `type ServerStatus = { id: string; status: string; confessionNumber: number | null }`.

- [ ] **Step 1: Write the failing tests**:
  - `reads Auto-post from the server`: fetch resolves ok with `{ autoPublish: true }` → `{ autoPublish: true }`.
  - `reads Auto-post as off when the server can't be reached`: fetch rejects, or answers `ok: false` → `{ autoPublish: false }`.
  - `lists my confessions' statuses`: fetch resolves `{ items: [...] }` → the items; a rejected fetch → `[]`.
  - `mergeServerStatuses`:
    - a local `pending` post published on the server as 12 → `{ status: 'published', number: 12 }`;
    - `removed` and `rejected` → `'rejected'`;
    - `under_review` → `'pending'`;
    - an id the server doesn't list, or an unchanged row → not in the result.
- [ ] **Step 2: Run** `npx vitest run tests/submitConfession.test.ts tests/ownStatus.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Composer** loads the setting on open; until it does, the button reads "Send for review". The label is `inTelegram && autoPublish ? 'Publish anonymously' : 'Send for review'`.
  - **Waiting-post success text in Telegram:** EN `An admin will check it before it appears. The bot will message you when it is published.` AM `አስተዳዳሪ ከመታተሙ በፊት ይመለከተዋል። ሲታተም ቦቱ መልእክት ይልክልዎታል።`
  - **Browser success text:** keeps "Open the app in Telegram to publish instantly" only while `autoPublish`.
  - **MyConfessions** fetches on open and applies the patches with `updateOwnConfession`, then re-reads.
  - **Privacy rule "Do not spam":** EN `Admins remove spam and posts that break the rules.` AM `አስተዳዳሪዎች ስፓምንና ህግ የሚጥሱ ልጥፎችን ያስወግዳሉ።`
  - **heroConfig:** `Posts go live instantly · zero names attached.` becomes `Admins remove harmful posts · zero names attached.`, and `ወዲያውኑ ይታተማል · ስም አይታተምም።` becomes `አስተዳዳሪዎች ጎጂ ልጥፎችን ያስወግዳሉ · ስም አይታተምም።`
- [ ] **Step 4: Run** the same command plus `npm run typecheck`. Expected: PASS, exit 0.

### Task 7: README, full verification, ship

**Files:** `README.md` ("Automatic confession publication" section: the switch, its default, who can change it, what each mode does); `api/index.mjs` (rebuilt).

- [ ] **Step 1:** Update the README section.
- [ ] **Step 2: Run** `npx vitest run`, then `npm run typecheck`, `npm run build:api` and `npm run build`. Expected: every test passes, and each command exits 0.
- [ ] **Step 3:** Run `git log -3` and `git status`. Stage this plan's files by name, check the staged diff has no private IDs, and ask the owner before committing, deploying (`PORT=4519 npm run deploy`) and pushing.
