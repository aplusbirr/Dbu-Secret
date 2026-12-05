# Admin Replies Tab and Confession Delete: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins can read every reply along with who wrote it, remove bad
replies, ban the people who wrote them, and delete published confessions from
the `/admin` dashboard.

**Architecture:** Add one endpoint, `GET /api/v1/staff/comments`, which is a
paged list of all replies. The `/moderation/history` response gains a reply
count. The UI goes in a new focused file, `apps/admin/src/Replies.tsx`. It
holds the Replies tab and the inline replies panel for a History card. `App.tsx`
only wires them in: the section, nav, copy, and History buttons.

**Tech Stack:** Fastify 4, Prisma 5, React 18, Vite, Vitest (Fastify `inject`
with a mocked `prisma`).

**Spec:** `docs/superpowers/specs/2026-12-05-admin-replies-and-delete-design.md`

## Global Constraints

- Delete and remove only hide things: status becomes `removed`. Nothing is
  erased, and each action writes an audit log entry.
- Who wrote a reply, the Replies tab, Remove, and Delete are for `admin` and
  `super_admin` only: `activeAdmin(req, reply, false, true)` on the server and
  `canManageUsers` in the UI.
- Every destructive action calls `window.confirm` first.
- Every new piece of UI text exists in both English and Amharic.
- 25 replies per page, matching `PAGE_SIZE` in `staff.ts`.
- Commit only when the user asks. The working tree holds other people's
  uncommitted work, so never use `git add -A`.

## Review Focus

- A reply whose writer account is gone (`author: null`). The card shows
  "Unknown writer" and no Ban button.
- A reply from a web visitor. The card shows "Browser #XXXXXXXX" with no
  Telegram ID, and Ban still works.
- A reply on a confession that was already removed. It is still listed, and
  the card says the confession was removed.
- Bad query values (`status=foo`, `page=0`, a `userId` that is not a UUID).
  These get a 400, not a 500.
- Deleting a confession another admin has already removed. The 409 message
  appears as the error, and the card switches to "Removed".

---

### Task 1: `GET /staff/comments`, the paged list of all replies

**Files:**
- Modify: `apps/api/src/routes/staff.ts`. Add the route next to
  `/confessions/:id/comments`, and pull out the commenter mapping it shares
  with that route.
- Test: `tests/staffUsers.test.ts`, in the `admin reply moderation` describe.
  Add `count: vi.fn()` to `prismaMock.comment`.

**Interfaces:**
- Produces: `GET /api/v1/staff/comments?status=published|removed|all&userId=<uuid>&page=<n>`, which returns
  `{ items: AdminReply[], total: number, page: number, pageSize: 25 }`, where
  `AdminReply = { id, content, status, createdAt, commenter: Commenter | null, confession: { id, number: number | null, status, snippet: string } }`
  and `Commenter = { id, alias, name, username, telegramId, kind: 'telegram' | 'web', isBanned }`.
  This is the same commenter shape `/confessions/:id/comments` returns today.
  `status` defaults to `published`. Newest replies come first. `snippet` is the
  first 120 characters of the confession content.
- Audit log: `{ action: 'view_comments', entity: 'comment', entityId: userId ?? null }`.

- [ ] **Step 1: Write the failing tests**
  - `lists the newest replies across confessions with writer and confession`:
    the admin gets a 200. `comment.findMany` is called with
    `where: { status: 'published' }`, `orderBy: { createdAt: 'desc' }`,
    `skip: 0`, `take: 25`. Item 0 matches the commenter shape from the
    existing test plus `confession: { id: 'conf-1', number: 12, status: 'published', snippet: <first 120 chars> }`.
    The body has `{ total: 1, page: 1, pageSize: 25 }`. The audit log is
    called with `view_comments`.
  - `filters to one writer`: `?userId=<uuid>&status=all` produces
    `where: { authorId: <uuid> }`, and the audit log `entityId` is that uuid.
  - `rejects bad filters`: `status=foo`, `page=0`, and `userId=nope` each get
    a 400, and `findMany` is not called.
  - `keeps the reply list admin-only`: a moderator gets a 403, and `findMany`
    is not called.
- [ ] **Step 2: Run them and see them fail.** Run
  `npx vitest run tests/staffUsers.test.ts`. Expected: the 4 new tests fail
  with a 404 or a mismatch.
- [ ] **Step 3: Implement the route.** Add
  `function commenterView(author): Commenter | null`. Use it in both comment
  routes. Run `findMany` and `count` in parallel, and select
  `confession: { select: { id, confessionNumber, status, content } }`.
- [ ] **Step 4: Run the tests and see them pass.** Run
  `npx vitest run tests/staffUsers.test.ts`. Expected: all pass, including the
  existing per-confession test.

### Task 2: Reply counts in History

**Files:**
- Modify: `apps/api/src/routes/moderation.ts`, the `/history` include.
- Test: create `tests/moderationHistory.test.ts`, using the same Fastify, JWT,
  and mocked-prisma setup as `tests/staffUsers.test.ts`, but registering
  `moderationRoutes` at `/api/v1/moderation`.

**Interfaces:**
- Produces: each history item gains `_count: { comments: number }`, which
  counts only `status: 'published'` replies.

- [ ] **Step 1: Write the failing test.** Name it
  `history counts only visible replies`. Expect `confession.findMany` to be
  called with
  `include: { category: true, _count: { select: { comments: { where: { status: 'published' } } } } }`.
- [ ] **Step 2: Run it and see it fail.** Run
  `npx vitest run tests/moderationHistory.test.ts`.
- [ ] **Step 3: Add the `_count` include.**
- [ ] **Step 4: Run it and see it pass.**

### Task 3: Admin UI: the Replies tab, History buttons, and Delete

**Files:**
- Create: `apps/admin/src/Replies.tsx`.
- Modify: `apps/admin/src/App.tsx`. Changes: the `Section` type, `NAV_GROUPS`
  moderation group, `canOpenSection`, `sections` and `sectionSubs` copy (en
  and am), `HistoryItem` (add `_count?: { comments: number }`), the History
  card buttons, and a `removeConfession` handler.
- Modify: `apps/admin/src/icons.tsx`. Add a `replies` case to
  `SectionIconName` and `SectionIcon` (a speech-bubble path).
- Modify: `apps/admin/src/refresh.css`. Add styles for the reply card and
  the inline panel.

**Interfaces:**
- Consumes: the Task 1 endpoint and `AdminReply` shape. The existing
  `GET /staff/confessions/:id/comments`, `POST /staff/comments/:id/remove`,
  `POST /staff/confessions/:id/remove`, and
  `POST /staff/users/:id/ban { banned }`.
- Produces, from `Replies.tsx`:
  - `RepliesSection(props: ReplyApiProps)`: the full tab. It has a
    visible/removed/all filter, a "Showing replies by X ✕" chip when a
    writer filter is set, paging, and a list of `ReplyCard`s.
  - `ConfessionReplies(props: ReplyApiProps & { confessionId: string })`:
    the inline list under one History card. It loads
    `/staff/confessions/:id/comments` when it mounts.
  - `ReplyApiProps = { token: string; lang: 'en' | 'am'; onUnauthorized: () => void; onToast: (msg: string) => void; onError: (msg: string | null) => void }`.
  - Inside the file: `ReplyCard` shows the writer line (name, @username,
    ID or Browser ref, and a Banned badge), the time, the text, an "On #0012 ·
    snippet" line (Tab only), and buttons for Remove (if visible), Ban/Unban
    (if there is a writer), and "All replies by this person" (Tab only). A ban
    updates `isBanned` on every loaded card by the same writer. Its bilingual
    copy lives in a `REPLY_COPY` record in the same file.
- In History (admins only), published items show `Replies (n)`, which toggles
  `<ConfessionReplies>`, and `Delete`. Delete confirms, then posts to
  `/staff/confessions/:id/remove`, then sets that history item's `status` to
  `removed`. On a 409 it does the same and shows the server message.

- [ ] **Step 1: Add the `replies` icon, section type, nav entry, gating, and
  copy.**
- [ ] **Step 2: Write `Replies.tsx`.**
- [ ] **Step 3: Wire the History buttons, `removeConfession`, and the section
  render.**
- [ ] **Step 4: Verify.** Run `npm run typecheck`, `npm run build`, and
  `npx vitest run`. Expected: no type errors, both builds succeed, and every
  test passes.
