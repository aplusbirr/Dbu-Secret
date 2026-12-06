# Facebook-style comments, Stage 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real replies one level deep, shared comment likes, replying as Author, a "someone replied to your comment" bot message with View reply / Reply, a Facebook-style comment sheet, and reply context in the console.

**Architecture:** Two new comment columns (`parent_id`, `reply_to_id`), an `as_confessor` flag and a `comment_likes` table, shipped by the build's `prisma db push`. The confession routes read and write threads and likes. One API module, `commentNotices.ts`, decides who hears about a comment; the comment route and the bot both call it. The Mini App gets pure thread helpers (`commentThread.ts`) and a presentational `CommentRow`; `CommentsSheet` wires them up.

**Tech Stack:** Prisma 5.22 / Postgres (Neon), Fastify 4, Telegraf, React 18 + Vite, Vitest (`renderToStaticMarkup` for components).

**Spec:** `docs/superpowers/specs/2026-12-06-facebook-style-comments-design.md`

## Global Constraints

- Every new user-facing string in English and Amharic. In the Mini App and bot, "confession" is ምስጢር and "comment" is አስተያየት; the console keeps its own words (ምላሽ for a reply).
- Tests use made-up Telegram IDs (2001, 3002, 7001). The owner's ID and email never appear.
- The local `.env` is the production database: tests mock Prisma; nothing local writes to it.
- `prisma generate` hits EPERM while the owner's API dev server (port 4000) runs. Never stop the owner's dev servers. If it fails, check whether `node_modules/.prisma/client/index.d.ts` already has `CommentLike`. If not, ask the owner to stop the API dev server for a minute.
- Comment notices go only for comments written by Telegram accounts (`telegramId > 0`), never to the comment's own writer.
- Telegram button data is at most 64 bytes: the reply button is `rc:<commentId>`.
- Commit, deploy and push only with the owner's yes. Stage files by name after `git log -3` and `git status`.
- **Plan decisions** (argued from the spec):
  - The confessor's "new comment" notice is for top-level comments only. A reply notifies the person answered, per the spec's no-flooding anti-goal.
  - The reply chip's name comes from the thread's own personas (the names readers see), so the API sends `replyToId` but no `replyToAlias`.
  - Photo and voice buttons are hidden in the live app until Stage 2, per the "looks posted but reached nobody" anti-goal.
  - A confessor commenting through the bot on their own confession posts as Author, the spec's default, because the bot has no chooser.

## Review Focus

1. A `replyToId` that belongs to another confession → 404, nothing created (Task 1 test `refuses a reply to a comment on another confession`).
2. Liking twice (a double tap) → still one like (Task 2 test `counts a second like from the same person once`).
3. The bot's 💬 Reply tapped after the comment or its thread was removed → "no longer available", nothing created (Task 4 test `refuses a reply to a removed comment`).
4. The live app must not add the phone's old local like on top of the server's count (Task 5 test `uses the server's likes in the live app`).
5. A link to a removed or unknown comment opens the comments without a crash or a highlight (Task 7 test `ignores a link to a comment that is not in the thread`).

---

### Task 1: Threaded comments in the API (schema included)

**Files:**
- Modify: `prisma/schema.prisma` (Comment, new CommentLike, User relation), `packages/validation/src/index.ts` (`commentSchema`), `apps/api/src/routes/confessions.ts` (GET/POST `/:id/comments`, `commentCounts`)
- Test: `tests/commentThreads.test.ts` (new), `tests/confessionCommentsAccess.test.ts` (update the exact-shape assertion)

**Interfaces:**
- Produces:
  - Prisma `Comment.parentId: string | null`, `Comment.replyToId: string | null`, `Comment.asConfessor: boolean` (relations `parent`/`replies` "CommentThread", `replyTo`/`answers` "CommentReplyTo", both `onDelete: Cascade`), plus `@@index([parentId])`.
  - `CommentLike { commentId, userId, createdAt }`, `@@id([commentId, userId])`, `@@map("comment_likes")`.
  - `commentSchema` accepts `replyToId?: uuid`, `asConfessor?: boolean`.
  - GET item: `{ id, content, createdAt, authorAlias: string | null, mine, asConfessor, parentId: string | null, replyToId: string | null, likes: number, liked: boolean }`, plus top-level `viewerIsAuthor: boolean`. POST returns the same item shape with `mine: true, likes: 0, liked: false`.
  - The visibility filter used everywhere: `{ status: 'published', OR: [{ parentId: null }, { parent: { status: 'published' } }] }`.

- [ ] **Step 1: Write the failing tests** (`tests/commentThreads.test.ts`, mocks as in `confessionCommentsAccess.test.ts`, plus `vi.mock('../apps/api/src/commentNotices.js', () => ({ notifyCommentActivity: vi.fn(async () => undefined) }))`):
  - `lists replies with their thread, likes and Author flag`: findMany rows with `parentId`, `replyToId`, `asConfessor`, `_count: { likes: 3 }`, `likes: [{ userId: 'viewer-1' }]` → item has `likes: 3, liked: true, parentId, replyToId`. An Author row whose author has alias `'Quiet Cedar'` → `authorAlias: null`. `viewerIsAuthor` is true when `confession.authorId` is the viewer.
  - `hides replies whose comment was removed`: findMany's `where` contains `OR: [{ parentId: null }, { parent: { status: 'published' } }]`.
  - `threads a reply to a reply under the top comment`: target `{ id: 'c-2', parentId: 'c-1' }` → `comment.create` data has `parentId: 'c-1', replyToId: 'c-2'`.
  - `threads a reply to a top comment under itself`: target `{ id: 'c-1', parentId: null }` → `parentId: 'c-1', replyToId: 'c-1'`.
  - `refuses a reply to a comment on another confession`: findFirst `where` includes `confessionId` of the URL; it returns null → 404 `not_found`, `comment.create` not called.
  - `lets only the confessor post as Author`: `asConfessor: true` from a non-author → 403 `forbidden`; from the author → created with `asConfessor: true`, response `authorAlias: null`.
  - `rejects a reply id that is not an id`: `replyToId: 'abc'` → 400.
  - `counts only visible comments on the feed`: the `$queryRaw` SQL for comment counts contains `parent_id IS NULL`.
  - Update `returns anonymous comments for a published confession` to the new shape (`asConfessor: false, parentId: null, replyToId: null, likes: 0, liked: false`).
- [ ] **Step 2: Run** `npx vitest run tests/commentThreads.test.ts tests/confessionCommentsAccess.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Schema per Interfaces. `npx prisma validate`, then `npx prisma generate` (EPERM rule above).
  - GET: one `findMany` with `select` adding `asConfessor, parentId, replyToId, _count: { select: { likes: true } }`, and `likes: { where: { userId: viewer.id }, select: { userId: true } }` when there is a viewer. Missing fields default (`?? 0`, `?? null`, `?? false`).
  - POST:
    - target = `comment.findFirst({ where: { id: replyToId, confessionId: id, ...visible } })`;
    - `parentId = target.parentId ?? target.id`;
    - an Author post from a non-author → 403 `'Only the confessor can reply as Author.'`;
    - replace the inline `notifyComment` call with `inBackground(notifyCommentActivity(comment.id))`, keeping `notifyCommentPosted`.
  - `commentCounts`: the same SQL with `LEFT JOIN comments p ON p.id = c.parent_id`, counting `c.status = 'published' AND (c.parent_id IS NULL OR p.status = 'published')`.
  - Create `apps/api/src/commentNotices.ts` exporting `notifyCommentActivity(commentId: string): Promise<void>` as an empty function for now (Task 3 fills it).
  - `tests/background.test.ts`: mock `commentNotices.js`, and expect `notifyCommentActivity('comment-1')` in place of the `notifyComment` expectation. Two background tasks remain.
- [ ] **Step 4: Run** the Step 2 command plus `npx vitest run tests/background.test.ts`. Expected: PASS.

### Task 2: Shared likes

**Files:** Modify `apps/api/src/routes/confessions.ts`. Test `tests/commentLikes.test.ts` (new).

**Interfaces:**
- Consumes: Task 1 schema and visibility filter.
- Produces: `PUT /confessions/:id/comments/:commentId/like` and `DELETE …/like`, both returning `{ likes: number, liked: boolean }`.

- [ ] **Step 1: Write the failing tests:**
  - `likes a visible comment once`: PUT → `commentLike.upsert` with `where: { commentId_userId: { commentId, userId } }`, `update: {}` → `{ likes: <count>, liked: true }`.
  - `counts a second like from the same person once`: two PUTs → both upsert (no create) → same count.
  - `unlikes`: DELETE → `commentLike.deleteMany({ where: { commentId, userId } })` → `liked: false`.
  - `asks who is liking`: no identity → 401. `refuses a banned account`: PUT → 403. `refuses a hidden comment`: findFirst null → 404.
- [ ] **Step 2: Run** `npx vitest run tests/commentLikes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - PUT upserts the user the way POST comment does, then checks the ban and visibility.
  - DELETE finds the user; with no user it answers `liked: false` with the count.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 3: Who hears about a comment

**Files:** Modify `apps/api/src/commentNotices.ts`, `apps/api/src/notify.ts` (`notifyCommentReply`), `apps/api/src/miniApp.ts` (`miniAppCommentUrl`). Test `tests/commentNotices.test.ts` (new), `tests/notifyReplies.test.ts`.

**Interfaces:**
- Produces:
  - `notifyCommentReply(input: { telegramId: bigint; language: string | null; number: number | null; body: string; replyId: string }): Promise<boolean>`.
  - `miniAppCommentUrl(number: number | null, commentId: string): string` (adds `comment=<id>` to the post link).
  - `notifyCommentActivity(commentId)` loads the comment with its writer, its confession (number, author) and `replyTo.author`, then applies:
    - a. no writer, or a writer with `telegramId <= 0` → nobody;
    - b. answered writer ≠ comment writer, `telegramId > 0`, and no other reply to that comment from anyone but them in the 10 minutes before this one → `notifyCommentReply`;
    - c. a top-level comment (`replyToId` null) by someone other than the confessor → `notifyComment` to the confessor (`telegramId > 0`).
    - A reply never triggers (c).

- [ ] **Step 1: Write the failing tests:**
  - `tells the writer of the comment answered`: reply by 2001 to 3002's comment → `notifyCommentReply` with `telegramId: 3002n`, `replyId`; no `notifyComment`.
  - `tells the confessor about a new top-level comment`.
  - `does not tell the confessor about replies between others`.
  - `does not message about browser comments`: writer `telegramId: -5n` → nothing sent.
  - `does not message someone about their own reply`.
  - `holds a second reply notice for 10 minutes`: `comment.count` → 1 → no `notifyCommentReply`. The count's `where` has `replyToId`, `authorId: { not: <answered writer id> }` and `createdAt: { gte: <10 min before> }`.
  - `notifyReplies.test.ts`, `sends a reply notice with View reply and Reply`:
    - the payload's buttons are a `web_app` URL ending `comment=<replyId>` and `callback_data: 'rc:<replyId>'`;
    - EN text starts `💬 <b>New reply to your comment</b>`; AM text starts `💬 <b>ለአስተያየትዎ አዲስ ምላሽ</b>`.
- [ ] **Step 2: Run** `npx vitest run tests/commentNotices.test.ts tests/notifyReplies.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The notice copy:
  - EN: `💬 <b>New reply to your comment</b>\n\nSomeone replied to your comment on confession ${tag}:\n\n<i>“${excerpt}”</i>`, buttons `👀 View reply` and `💬 Reply`.
  - AM: `💬 <b>ለአስተያየትዎ አዲስ ምላሽ</b>\n\nበምስጢር ${tag} ላይ ለጻፉት አስተያየት ምላሽ ተሰጥቷል፦\n\n<i>“${excerpt}”</i>`, buttons `👀 ምላሹን ይመልከቱ` and `💬 መልስ ይስጡ`.
  - Both use the existing `deliver(..., button, callbackButton)`.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 4: Replying to a comment from Telegram

**Files:** Modify `apps/bot/src/index.ts`, `apps/api/src/routes/telegram.ts`. Test `tests/botCommentReplies.test.ts` (new; mocks as in `tests/botButtons.test.ts`), `tests/telegramWebhook.test.ts`.

**Interfaces:**
- Consumes: Task 1 columns; Task 3 `notifyCommentActivity`.
- Produces:
  - `BotOptions.onCommentPosted?: (commentId: string) => void | Promise<void>`;
  - `ReplyState.replyToId?: string`;
  - the action `rc:<uuid>`.

- [ ] **Step 1: Write the failing tests:**
  - `starts a reply to a comment`: `rc:<id>` on a visible comment sets `session.reply.replyToId` and sends the prompt with a force-reply.
  - `posts the reply under the comment's thread`: then text → `comment.create` data `{ parentId: <root>, replyToId: <id>, asConfessor: false }`, then `onCommentPosted(<new id>)`.
  - `posts as Author when the confessor replies`: the replier is the confession's author → `asConfessor: true`.
  - `refuses a reply to a removed comment`: findFirst null at tap, or at send → `replyUnavailable`, nothing created.
  - `hands a top-level comment to onCommentPosted`: with the option present, the bot sends no direct notice. Without it, today's direct notice stays.
  - `telegramWebhook.test.ts`: the webhook's bot is built with `onCommentPosted`, which calls `notifyCommentActivity`.
- [ ] **Step 2: Run** `npx vitest run tests/botCommentReplies.test.ts tests/telegramWebhook.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Copy, added next to `replyPrompt` and `replyPosted`:
  - `replyToCommentPrompt(tag)`:
    - EN `💬 Replying to a comment on confession ${tag}\n\nWrite your reply in one message. It will appear under that comment; your Telegram profile details will not be shown.\n\nSend /cancel to stop.`
    - AM `💬 በምስጢር ${tag} ላይ ላለ አስተያየት ምላሽ እየሰጡ ነው።\n\nምላሽዎን በአንድ መልእክት ይጻፉ። ከዚያ አስተያየት ስር ይታያል፤ የቴሌግራም የመገለጫ መረጃዎ አይታይም።\n\nለማቋረጥ /cancel ይላኩ።`
  - `replyToCommentPosted(tag)`:
    - EN `✅ Your reply on confession ${tag} has been posted.`
    - AM `✅ በምስጢር ${tag} ላይ የጻፉት ምላሽ ታትሟል።`
  - The confessor's top-level bot comments also post as Author.
- [ ] **Step 4: Run** the same command plus `npx vitest run tests/botButtons.test.ts`. Expected: PASS.

### Task 5: Mini App client and thread helpers

**Files:** Create `apps/miniapp/src/commentThread.ts`. Modify `apps/miniapp/src/api.ts`, `apps/miniapp/src/data.ts` (`CommentItem` gains `replyToId?: string; liked?: boolean`). Test `tests/commentThread.test.ts`, `tests/commentApi.test.ts` (new).

**Interfaces:**
- Produces:
  - `loadComments(confessionId): Promise<{ items: CommentItem[]; viewerIsAuthor: boolean }>`;
  - `postComment(confessionId, input: { content: string; replyToId?: string; asConfessor?: boolean }): Promise<CommentItem>`;
  - `setCommentLike(confessionId, commentId, liked: boolean): Promise<{ likes: number; liked: boolean }>`.
  - `commentThread.ts`:
    - `type ThreadSort = 'relevant' | 'newest' | 'oldest'`;
    - `interface CommentThread { comment: CommentItem; replies: CommentItem[] }`;
    - `buildThreads(items, sort): CommentThread[]`;
    - `REPLIES_SHOWN = 2`;
    - `foldReplies(replies, expanded): { shown: CommentItem[]; hidden: number }`;
    - `threadOf(items, commentId): string | null` (the top comment's id);
    - `displayLikes(item, source: 'live' | 'local', locallyLiked: boolean): { likes: number; liked: boolean }`.

- [ ] **Step 1: Write the failing tests:**
  - `buildThreads`:
    - puts replies under their top comment, oldest first;
    - drops replies whose top comment is missing;
    - `oldest` keeps list order, `newest` reverses it;
    - `relevant` sorts by likes, then reply count, then newest.
  - `foldReplies`: 5 replies collapsed → 2 shown, `hidden: 3`; expanded → all, `hidden: 0`.
  - `threadOf`: a reply's id → its parent's id; a top comment → itself; unknown → null.
  - `uses the server's likes in the live app`: `displayLikes({ likes: 4, liked: true }, 'live', true)` → `{ likes: 4, liked: true }`; local: `({ likes: 0 }, 'local', true)` → `{ likes: 1, liked: true }`.
  - `commentApi`:
    - `postComment` sends `{ content, replyToId, asConfessor }` and maps `parentId`;
    - `setCommentLike(…, true)` uses PUT and `false` uses DELETE;
    - `loadComments` returns `viewerIsAuthor` and maps `likes` and `liked`.
- [ ] **Step 2: Run** `npx vitest run tests/commentThread.test.ts tests/commentApi.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Order by list position, not by parsing `createdAt`: optimistic items carry text like "just now".
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 6: The Facebook-style comment sheet

**Files:** Create `apps/miniapp/src/components/CommentRow.tsx`, `apps/miniapp/src/comments.css`. Modify `apps/miniapp/src/components/CommentsSheet.tsx`, `apps/miniapp/src/styles.css` (delete `.comment-*` rules nothing uses afterwards). Test `tests/commentRow.test.ts` (new).

**Interfaces:**
- Consumes: Task 5.
- Produces: `CommentRow(props: { id; lang; name; look; role: 'author' | 'you' | null; mention: string | null; text; time; likes; liked; nested; highlighted; canReply; onLike; onReply; actions?: ReactNode; children?: ReactNode })`. Its root has `id="comment-<id>"`.

- [ ] **Step 1: Write the failing tests** (`renderToStaticMarkup`):
  - `shows the Author badge` (role `author` → `Author`);
  - `starts a reply with the name it answers` (mention `@Quiet Cedar` → that text inside the bubble);
  - `shows a shared like count and the liked state` (likes 12, liked → `12`, `aria-pressed="true"`, `Liked`);
  - `offers Reply` (`canReply` → a `Reply` button);
  - `folds long text` (text over 320 characters → `See more`);
  - Amharic labels `ውደድ` / `ተወዷል` / `መልስ`.
- [ ] **Step 2: Run** `npx vitest run tests/commentRow.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** CommentRow, the look in the spec's sketch (`comments.css`, light and dark), then CommentsSheet:
  - threads via `buildThreads` + `foldReplies`, sort default `relevant`;
  - in the live app:
    - Reply on every saved comment, with **Replying to @name ✕** above the input;
    - likes through `setCommentLike`, optimistic and reverted on failure;
    - a failed send keeps the draft and the reply target and shows `t.failed`, never saving on the phone;
    - photo and voice buttons hidden;
  - the Author / username switch when `viewerIsAuthor` (default Author) or in demo mode;
  - a `···` button opens Edit / Delete (mine) or Report (others);
  - three skeleton rows while loading.
  - Labels:

    | Key | EN | AM |
    |---|---|---|
    | Most relevant / Newest / Oldest | as written | በጣም ተዛማጅ / አዲስ / ቀደምት |
    | Like / Liked | as written | ውደድ / ተወዷል |
    | Reply | Reply | መልስ |
    | Replying to (`name`) | `Replying to ${name}` | `ለ${name} መልስ እየሰጡ ነው` |
    | View more (`n`) | `View ${n} more ${n === 1 ? 'reply' : 'replies'}` | `ተጨማሪ ${n} ምላሾችን ይመልከቱ` |
    | Hide replies | as written | ምላሾችን ደብቅ |
    | See more | as written | ተጨማሪ አሳይ |
    | More options | as written | ተጨማሪ አማራጮች |
    | Write a comment… / Write a reply… | as written | አስተያየት ይጻፉ… / ምላሽ ይጻፉ… |
    | Comment as | as written | የሚለጥፉበት ስም |
- [ ] **Step 4: Run** the Step 2 command, `npx vitest run tests/comments.test.ts`, and `npm run typecheck`. Expected: PASS, exit 0.

### Task 7: Opening a reply from the bot's link

**Files:** Create `apps/miniapp/src/deepLink.ts`. Modify `apps/miniapp/src/App.tsx`, `components/Feed.tsx`, `components/ConfessionCard.tsx`, `components/CommentsSheet.tsx`. Test `tests/deepLink.test.ts` (new).

**Interfaces:**
- Consumes: `threadOf` (Task 5); the `comment=<id>` link (Task 3).
- Produces:
  - `readCommentLink(search: string): string | null` (a UUID or null);
  - props `Feed.focusCommentId`, `ConfessionCard.openCommentId`, `CommentsSheet.focusCommentId` (all `string | null`).

- [ ] **Step 1: Write the failing tests:**
  - `reads the comment a link points to` (`?post=12&comment=<uuid>` → the uuid);
  - `ignores a malformed comment link` (`comment=abc` → null);
  - `ignores a link to a comment that is not in the thread` (`threadOf(items, unknown)` → null, so nothing expands or highlights).
- [ ] **Step 2: Run** `npx vitest run tests/deepLink.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The focused post's card opens its comments.
  - After loading, the sheet expands the thread, scrolls `comment-<id>` into view, and highlights it for 2.6 s (the feed's timing).
- [ ] **Step 4: Run** the same command plus `npm run typecheck`. Expected: PASS.

### Task 8: Reply context in the console

**Files:** Modify `apps/api/src/routes/staff.ts` (`GET /confessions/:id/comments`, `GET /comments`), `apps/admin/src/Replies.tsx`. Test `tests/staffReplyContext.test.ts` (new; mocks as in `tests/staffUsers.test.ts`).

**Interfaces:**
- Produces:
  - staff comment items gain `asConfessor: boolean` and `replyTo: { id: string; excerpt: string; alias: string | null; asConfessor: boolean } | null`, where `excerpt` is the first 140 characters;
  - `ReplyContext({ replyTo, lang })` in `Replies.tsx`.

- [ ] **Step 1: Write the failing tests:**
  - `shows which comment a reply answers` (route maps `replyTo` with excerpt and alias);
  - `hides the alias of an Author comment answered` (`alias: null`);
  - `ReplyContext` renders `↳ Reply to @quiet.cedar` / `↳ Reply to the Author`;
  - AM `↳ ለ@quiet.cedar የተሰጠ ምላሽ` / `↳ ለጸሐፊው የተሰጠ ምላሽ`;
  - the badge `Posted as Author` / `በጸሐፊነት የተለጠፈ`.
- [ ] **Step 2: Run** `npx vitest run tests/staffReplyContext.test.ts tests/staffUsers.test.ts`. Expected: FAIL (new tests).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 9: README, full verification, ship

**Files:** `README.md` (comments: replies, likes, Author, reply notices; photo and voice hidden until Stage 2), `api/index.mjs` (rebuilt).

- [ ] **Step 1:** Update the README.
- [ ] **Step 2: Run** `npx prisma generate` (EPERM rule), `npx vitest run`, `npm run typecheck`, `npm run build:api`, `npm run build`. Expected: all pass, each exits 0.
- [ ] **Step 3:** Run `git log -3` and `git status`, stage by name, and scan the staged diff for private data. Ask the owner before committing, deploying (`PORT=4519 npm run deploy`, whose build pushes the schema) and pushing. After the deploy, check `GET /api/v1/confessions/<a published id>/comments` answers with `viewerIsAuthor`.
