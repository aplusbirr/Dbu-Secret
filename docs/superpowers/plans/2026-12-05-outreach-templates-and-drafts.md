# Outreach Templates, Saved Drafts and Bot Button Styles: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Broadcast ready-made templates and team-shared saved drafts,
and give Bot buttons ready-made styles and a live preview.

**Architecture:**
- **Drafts:** a new Prisma model, plus a new Fastify plugin at
  `/api/v1/moderation/broadcast/drafts`.
- **UI data and pure logic:** templates, styles, blank-finding, and the bot
  menu row layout. These go in `apps/admin/src/outreach.ts`, which is
  unit-tested.
- **UI pieces:** the components go in `apps/admin/src/Outreach.tsx`.
  `App.tsx` keeps its current state and wires them in.

**Tech Stack:** Prisma 5, Fastify 4, React 18, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-outreach-templates-and-drafts-design.md`

## Global Constraints

- Drafts are for admins and super admins only:
  `activeAdmin(req, reply, false, true)`.
- Limits: title up to 100 characters, message up to 3,900, audience
  `all` | `en` | `am`, at most 50 drafts.
- All new UI text is in English and Amharic.
- Nothing sends on its own. Sending still needs the confirm box and Send.
- The bot preview's layout must match `apps/bot/src/index.ts`. The rows are
  open; write; privacy + help; channel + language. Empty rows are dropped.
- The bot and dev API on the user's PC lock Prisma's engine file. Run
  `prisma generate` anyway: it rewrites the client code and types, then fails
  only on the identical engine file. Afterwards, check that
  `new PrismaClient().broadcastDraft` exists.

## Review Focus

- Opening a draft while the form has unsaved changes. Ask before replacing
  the form.
- Deleting the draft that is currently open. The form becomes a new,
  unsaved message, and its text is kept.
- A template picked for All users must stay within 100 characters for the
  title and 3,900 for the message. Tested.
- Saving when 50 drafts already exist. The server returns 409, and its
  message is shown.
- Bot styles must pass `validateBotMenuConfig`. Tested for every style.

---

### Task 1: The drafts table and API

**Files:**
- Modify: `prisma/schema.prisma`. Add `BroadcastDraft`.
- Create: `apps/api/src/routes/broadcastDrafts.ts`.
- Modify: `apps/api/src/server.ts`. Register the plugin at
  `/api/v1/moderation/broadcast/drafts`.
- Test: `tests/broadcastDrafts.test.ts`.

**Interfaces:**
- Produces `Draft = { id, title, message, audience: 'all'|'en'|'am', updatedBy: string|null, createdAt, updatedAt }`.
  - `GET /` returns `{ items: Draft[] }`, ordered by `updatedAt` newest
    first, at most 50.
  - `POST /` with `{ title, message, audience }` returns 201 and the
    `Draft`.
  - `PUT /:id` with the same body returns the `Draft`, or 404.
  - `DELETE /:id` returns `{ ok: true, id }`, or 404.
  - Bad input returns 400 with `validation_error`.
  - Creating a 51st draft returns 409 with `drafts_full`.

- [ ] Write the failing tests:
  - Each request type succeeds for an admin. Each change writes an audit
    log entry (`create_broadcast_draft`, `update_broadcast_draft`,
    `delete_broadcast_draft`, with entity `broadcast_draft`).
  - A moderator gets 403.
  - An empty title and an empty message together get 400.
  - A title over 100 characters gets 400.
  - A message over 3,900 characters gets 400.
  - A bad audience gets 400.
  - Creating when the count is 50 gets 409.
  - An unknown id gets 404 for both PUT and DELETE.
- [ ] Run them and see them fail.
- [ ] Add the model, run `prisma generate`, and implement the plugin.
- [ ] Run `npx vitest run tests/broadcastDrafts.test.ts`. Expected: all
  pass.

### Task 2: Templates, styles and the menu layout

**Files:**
- Create: `apps/admin/src/outreach.ts`.
- Test: `tests/outreach.test.ts`.

**Interfaces:**
- Produces:
  - `BROADCAST_TEMPLATES: BroadcastTemplate[]`, where
    `BroadcastTemplate = { id, icon, name: {en, am}, en: {title, message}, am: {title, message} }`.
  - `fillTemplate(t, audience) => { title, message }`. For `en` or `am`, it
    uses that language. For `all`, the title is `${en.title} · ${am.title}`,
    or the English title alone if that would be over 100 characters. The
    message is the English text, then a blank line, then the Amharic text.
  - `findBlanks(text) => string[]`: the unique `[word]` blanks, in order.
  - `BOT_MENU_STYLES: BotMenuStyle[]`, where
    `BotMenuStyle = { id, name: {en, am}, description: {en, am}, config: BotMenuConfig }`.
  - `botMenuRows(config, lang) => string[][]`: the labels, in the bot's rows.

- [ ] Write the failing tests:
  - Every template, filled for each audience, fits 100/3,900.
  - `findBlanks('On [date] at [time], [date]')` returns
    `['[date]','[time]']`.
  - Every style passes `validateBotMenuConfig`.
  - `botMenuRows(DEFAULT, 'en')` returns 4 rows of sizes [1,1,2,2].
  - With only open and language enabled, it returns
    `[['✨ Open DBU Secret'], ['🌐 አማርኛ']]`.
- [ ] Run them and see them fail. Implement. Run them and see them pass.

### Task 3: UI and wiring

**Files:**
- Create: `apps/admin/src/Outreach.tsx`, which exports `TemplatePicker`,
  `DraftsPanel`, `TelegramPreview`, `BlanksWarning`, `BotMenuStyles` and
  `BotMenuPreview`.
- Modify: `apps/admin/src/App.tsx`. Changes: an audience segmented control,
  the pieces above, `openDraftId` and `openDraftSnapshot` state, and the
  bot menu saved snapshot, unsaved flag and primary-button rule.
- Modify: `apps/admin/src/refresh.css`, and add audit labels for the 3 new
  actions.

- [ ] Build it, then run `npm run typecheck`, `npx vitest run` and
  `npm run build`. Expected: all clean.
