# Finish comments: photo and voice for everyone, plus the open minors

> For agentic workers: executed inline (superpowers:executing-plans); the owner said "just do it, I need a
> 100% completed project". Steps are RED → GREEN with vitest.

**Goal:** ship Stage 2 of `docs/superpowers/specs/2026-12-06-facebook-style-comments-design.md` (one photo or one
voice note per comment, for everyone) and close the minors left open after `75fcbf4`.

**Spec:** `docs/superpowers/specs/2026-12-06-facebook-style-comments-design.md` (Stage 2 goals 7–8 and
"Stage 2 decisions already agreed").

## Global constraints (from the spec and the owner)

- Every new string in English and Amharic. In the Mini App and bot, "confession" is ምስጢር and "comment" is አስተያየት.
- Tests use made-up Telegram IDs; the owner's ID and email never appear in code, tests or commits.
- The local `.env` points at the production database: no writes from local runs. Schema changes ship with the
  deploy (`prisma db push` in the Vercel build); they must be additive.
- Another writer has uncommitted edits in this folder (avatar, profile, style files). Commit only verified blobs
  from a clean copy; a file of theirs that this work must touch (`Profile.tsx`) is committed as HEAD + this change.
- Each commit, deploy and push needs the owner's explicit yes (AskUserQuestion).

## Part A: open minors

- **A0 One word for "confession".** Replace ኑዛዜ with ምስጢር across `apps/miniapp/src` (MyConfessions, Feed,
  commentRefusals, adminData, Profile). Test: `tests/amharicWording.test.ts` finds no ኑዛዜ in `apps/miniapp/src` or
  `apps/bot/src`.
- **A1 My confessions refusals in the reader's language.** `editConfession` / `deleteConfession` throw
  `problem(res, …)` (keeps the server's code); `confessionRefusals(lang)` (in `commentRefusals.ts`) maps
  `unauthorized`, `not_found`, `not_deletable`, `not_editable`, `validation_error`, `banned`; MyConfessions shows
  `failureNote(cause, fallback, refusals)`.
- **A2 Likes never collide.** `PUT …/like` inserts with `commentLike.createMany({ skipDuplicates: true })`
  (INSERT … ON CONFLICT DO NOTHING) instead of a read-then-write upsert.
- **A3 The first page shows at once.** `loadComments(id, since, { onFirstPage })` hands the first page to the sheet
  before it follows the remaining pages.
- **A4 The flood guard holds under races.** The count and the insert run in one transaction behind
  `pg_advisory_xact_lock(hashtext('comment-flood'), hashtext(<user id>))`; a cheap count before it still rejects
  early.

## Part B: photo and voice comments (Stage 2)

- **B1 Data.** `Comment.mediaKind String? @map("media_kind")` ('photo' | 'voice'),
  `mediaMime String? @map("media_mime")`, `mediaSeconds Int? @map("media_seconds")`. Additive, nullable.
- **B2 Validation.** `commentSchema` accepts `media?: { mime, data (base64), seconds? (1–60) }`; text may be empty
  when media is present (still ≤ 2,000 characters). `commentEditSchema` keeps editing text-only and non-empty.
- **B3 Storage (`apps/api/src/commentMedia.ts`).** Types: photo `image/jpeg|png|webp` (≤ 3 MB), voice
  `audio/webm|ogg|mp4` (≤ 2 MB; MIME parameters such as `;codecs=opus` are dropped). First-bytes checks (EBML,
  `OggS`, `ftyp`, JPEG/PNG/WebP). Stored at `comments/<commentId>` in the bucket (or `MEDIA_DIR/comments/<id>` on
  disk) via storage helpers exported from `media.ts`. Exports `decodeCommentMedia`, `saveCommentMedia`,
  `removeCommentMedia`, `sendCommentMedia`, `readCommentMedia`, `commentMediaLink` (signed, for staff).
- **B4 API.** `POST /:id/comments` (bodyLimit 5 MB): decode → save under a new id → create the row in the A4
  transaction → on any failure remove the file. The list and the POST answer carry
  `media: { kind, mime, seconds } | null`. `GET /:id/comments/:commentId/media` serves only a visible comment of a
  published confession (bucket: 302 to a signed link; disk: byte ranges). Deleting a comment deletes its file.
  Reports name the attachment.
- **B5 Console API.** `/staff/comments` and `/staff/confessions/:id/comments` add `media` with a signed `url`;
  `/staff/comments/:id/remove` deletes the file.
- **B6 Admin alert.** `alertAdminsCommentMedia(commentId)` sends the photo/voice to each admin with the comment's
  text, the post number and buttons: 🗑 Remove (callback `cmrm:<commentId>`), 👀 View in the app, 🗂 Replies.
  `ReusableAttachment` learns audio (`sendVoice` for OGG/M4A, a file for WebM).
- **B7 Remove from Telegram.** Bot action `cmrm:<uuid>`: staff only; calls the new `BotOptions.onRemoveCommentMedia`
  (the API marks the comment removed, deletes the file, writes `auditLog` action `remove_comment_from_telegram`),
  then edits the alert's buttons to "Removed".
- **B8 Notices.** Reply/comment notices quote "📷 Photo" / "🎤 Voice note" (ፎቶ / የድምጽ መልእክት) when there is no text.
- **B9 Mini App.** `postComment` sends `media`; `mapComment` turns `media` into `{ kind, url, duration }` with the
  media route as `url`. CommentsSheet: camera and mic for every post; photos re-encoded as JPEG ≤ 1600 px; voice
  recorded ≤ 60 s at 32 kbps; the mic hides when the phone can't record or refuses the microphone.
- **B10 Console.** `Replies.tsx` shows the photo or a voice player for a reply with media.

## Done when

Clean copy (HEAD + only these files): typecheck, every test, `build:api`, `build` pass; then the owner's yes for
commit, deploy (after a read-only `prisma migrate diff` preview) and push; live checks after the deploy.
