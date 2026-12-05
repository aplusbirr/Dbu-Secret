# Admin Confession Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New-confession alerts to admins show the real attachment, every detail and section buttons. A new `/admin` command lists every console section as buttons.

**Architecture:**
- `apps/api/src/adminAlerts.ts` holds a pure formatter, `adminAlertMessages`, plus a loader and sender, `alertAdminsNewConfession`.
- The bot reaches it through a `createBot` option.
- The console learns `?section=` deep links from a small pure helper, `apps/admin/src/consoleLinks.ts`.

**Tech Stack:** Fastify 4, Telegraf 4.16, Prisma 5, React 18, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-admin-confession-alerts-design.md`

## Global Constraints

- Alerts go only to `ADMIN_TELEGRAM_IDS`, falling back to `VITE_ADMIN_IDS`.
- Alerts never fail or slow a submission: they run through `inBackground`, and every Telegram call is best effort.
- "Waiting" means a status of `pending`, `under_review` or `revision_requested`, as in the moderation queue.
- Message budget: a caption is at most 1,024 characters and each text message at most 3,500 visible characters. The full text is never cut.
- New console text needs English and Amharic. Bot alerts to staff are in English, as they are today.

## Review Focus

- A confession over 4,096 characters. The text must continue across messages, nothing may be lost, and the buttons go on the last message only.
- HTML in the text (`<`, `&`). It must be escaped in every chunk.
- A web visitor as the author. Show no Telegram identity; the author button searches by their alias.
- Telegram refuses the media. Fall back to a document; if that fails too, the card says the file is in the console.
- A non-admin sends `/admin`. They get the normal help, with no staff buttons.

---

### Task 1: Read attachment bytes

- Add `readMedia(id): Promise<{ bytes: Buffer; info: MediaInfo } | null>` to `apps/api/src/media.ts`. It reads from the bucket (GetObject) or from disk, without the header line.
- Tests go in `tests/media.test.ts`: bucket and disk both return the bytes; a missing file returns null.

### Task 2: Alert formatter and sender

- Create `apps/api/src/adminAlerts.ts` with:
  - `adminAlertMessages(input) => { caption: string | null; texts: string[]; keyboard }`;
  - `alertAdminsNewConfession({ confessionId, source })`.
- `notifyAdminsNewSubmission({ confessionId, source })` in `notify.ts` delegates to it.
- `routes/confessions.ts` passes `source` (`miniapp` or `web`).
- Tests go in `tests/adminAlerts.test.ts`:
  - every detail appears;
  - text is escaped;
  - long text splits with nothing lost;
  - caption mode versus split mode;
  - web visitors and missing authors are handled;
  - button URLs;
  - an upload followed by a file_id reuse;
  - the fallback to a document.

### Task 3: Bot

- Add a `createBot` option, `onConfessionSubmitted(confessionId)`. When it is given, the bot doesn't send its own alert.
- Add `/admin` and an `admin` callback for admins, showing every section with counts.
- Admins get a "🛡️ Staff console" row in their /start menu.
- `routes/telegram.ts` passes the hook, through `inBackground`, with source `bot`.
- Tests go in `tests/botButtons.test.ts`.

### Task 4: Console deep links

- Create `apps/admin/src/consoleLinks.ts` with `readConsoleLink(search)`.
- In `App.tsx`, apply the link once the user is signed in and the profile has loaded, checking role permissions.
- `RepliesSection` gets an `initialWriter` prop.
- Tests go in `tests/consoleLinks.test.ts`.

### Task 5: Verify

- Run `npm run typecheck`, `npx vitest run`, `npm run build:api` and `npm run build`. All must be clean.
