# Facebook-style comments: real replies, shared likes, Author replies, then photo and voice

## Intent

The owner wants the comments under each confession to "look more professional" and to "reply like Facebook":
reply to a specific comment, and see the reply nested under it. They also chose to make photo and voice
comments real for everyone, and to ship the work in two stages, replies first.

## What exists today (the gap)

The Mini App's comment sheet (`apps/miniapp/src/components/CommentsSheet.tsx`) already draws nested replies,
likes, an "Author" persona and photo/voice attachments. Almost none of it reaches the server:

- The `comments` table has no link between a reply and its comment, and the app sends only `{ content }`.
  In the live app the Reply button is hidden (it shows only in demo mode). A reply would land as a top-level
  comment for everyone.
- Comment likes are kept in the phone's storage (`toggleCommentLike`). Nobody else sees them.
- Replying "as the Author" exists only in demo mode.
- The photo and voice buttons show in the live app, but an attachment makes the app save the comment on the
  phone only ("Saved on this device"). If posting fails, a text comment is quietly saved on the phone too.

## Goals

### Stage 1: real replies and the new design (ships first)

1. **Replies, one level deep, as on Facebook.** Any comment can be replied to. A reply to a reply joins the
   same thread, under the top-level comment, and starts with an `@name` chip naming whom it answers.
2. **Shared likes.** One like per person per comment, counted for everyone. The viewer sees whether they liked it.
3. **Reply as Author.** On their own confession, the confessor chooses per comment between "Author" (their
   username stays hidden; the comment shows the Author name and badge) and their own username. "Author" is
   the default on their own confession. Nobody else can post as Author.
4. **"Someone replied to your comment."** The bot tells a Telegram user when someone replies to their
   comment. The message has **View reply** (opens the post with its comments, scrolled to the reply) and
   **💬 Reply** (answers that comment from Telegram, as a threaded reply).
5. **A professional look** (sketch below), in English and Amharic.
6. **The console's Replies page** shows what each reply answers, and marks Author comments.

### Stage 2: photo and voice for everyone (ships after Stage 1)

7. A comment may carry one photo or one voice note (up to 1 minute), visible to everyone, with or without
   text.
8. Each photo or voice comment alerts admins in Telegram with a **Remove** button. Anyone can report it.
   Removing it deletes the file.

## Non-goals

- Replies nested more than one level, and threads in the Telegram bot's own chat.
- Notifications for likes. "Edited" labels. Paging past the first 200 comments of a post.
- Stage 2 is not part of Stage 1's build; it gets its own plan after Stage 1 ships.

## Anti-goals (a failure even if it works)

- Revealing who the confessor is. An Author comment never carries the confessor's username, to students or
  to moderators. Admins keep their existing view of the real account, as for every comment.
- A comment that looks posted but reached nobody. In the live app, a failed post shows an error and keeps
  the draft; it is never quietly saved on the phone. Phone-only comments remain only in demo mode.
- Flooding someone's Telegram chat. At most one "replied to your comment" message per comment every
  10 minutes.
- Replies left dangling. When a comment is removed, by its writer or an admin, its replies disappear with it.

## Approaches

The owner picked **two stages, replies first**: Stage 1 (replies, likes, Author replies, notifications,
design) ships on its own deploy, then Stage 2 (photo and voice). The alternative was everything in one
release: one deploy, but nothing reaches students until voice recording works on every kind of phone.

For the media upload (Stage 2), the call is to send the file inside the comment request: the phone shrinks a
photo to about 1 MB, and a voice note is capped at 1 minute (about 0.5 MB). That fits Vercel's 4.5 MB
request limit and is simpler than the two-step direct upload that confessions use. A direct upload stays the
fallback if real files turn out larger.

## Design

### Data (Stage 1)

- `comments.parent_id` (nullable, the top-level comment of the thread) and `comments.reply_to_id`
  (nullable, the exact comment answered; equal to `parent_id` when answering the top-level comment). Both
  point to comments of the same confession. Deleting a comment row deletes its replies (`ON DELETE CASCADE`).
- `comments.as_confessor` (boolean, default false).
- New table `comment_likes (comment_id, user_id, created_at)`, primary key `(comment_id, user_id)`, both
  foreign keys cascading.
- All additive, so the build's `prisma db push` ships them without data loss.

### Rules (Stage 1)

- A reply's target must be a published comment on the same published confession. Answering a reply stores
  the target's `parent_id` as the new reply's `parent_id` (threads stay one level deep).
- `as_confessor: true` is accepted only from the confession's author; anyone else gets 403.
- Students see a comment only while it, and its top-level comment, are published. Comment counts on the
  feed follow the same rule.
- Likes: a person likes or unlikes a published comment; repeating either is harmless. Liking needs an
  identity (Telegram or browser), as commenting does. A banned account cannot like.
- Reply notice: sent to the writer of the comment answered when they are a Telegram user, are not the person
  replying, and haven't received one for that comment in the last 10 minutes (counted from replies to that
  comment). When the comment answered is the confessor's own comment, that one notice replaces the
  confessor's usual "new comment" notice, so nobody gets two messages for one reply.
- Bot reply: the **💬 Reply** button carries only the comment's id (`rc:<commentId>`; Telegram allows 64 bytes
  of button data). The reply it creates follows every rule above. A confessor replying through the bot to a
  comment on their own confession posts as Author. The existing **💬 Reply** on new-post messages
  (`reply:<confessionId>`) keeps creating a top-level comment.
- The `@name` chip shows the answered comment's username, or the Author name when it answers an Author
  comment. Both the API and the bot create comments, so every rule here applies to both.

### API (Stage 1)

- `GET /confessions/:id/comments` returns `{ items, viewerIsAuthor }`. Each item has `id, content, createdAt,
  authorAlias` (null for Author comments), `mine, asConfessor, parentId, replyToId, replyToAlias` (null when
  answering an Author comment), `likes, liked`.
- `POST /confessions/:id/comments` accepts `{ content, replyToId?, asConfessor? }`.
- `PUT` and `DELETE /confessions/:id/comments/:commentId/like` like and unlike, returning `{ likes, liked }`.
- Edit, delete and report keep their routes. The console's comment list adds the answered comment's excerpt
  and `asConfessor`.

### The look (Stage 1)

```
 Comments · 24                         Most relevant ▾
 ┌──────────────────────────────────────────────────┐
 │ ◉  quiet.cedar.204  · Author                       │
 │    ╭───────────────────────────────────╮           │
 │    │ Thank you all, this really helped.│ ❤ 12      │
 │    ╰───────────────────────────────────╯           │
 │    2h   Like   Reply   ···                         │
 │       ◉ bold.river.88                              │
 │         ╭──────────────────────────────╮           │
 │         │ @Author same thing happened  │           │
 │         │ to me in second year.        │           │
 │         ╰──────────────────────────────╯           │
 │         1h   Liked   Reply                         │
 │       ↳ View 3 more replies                        │
 ├──────────────────────────────────────────────────┤
 │ Replying to @bold.river.88                    ✕    │
 │ ◉ [ Write a reply…                        ] ➤      │
 └──────────────────────────────────────────────────┘
```

- Name inside a rounded grey bubble, then the text. Long text folds after six lines with **See more**.
- Under the bubble: time (short, "2h"), **Like** (bold and coloured when liked), **Reply**, and a `···`
  menu for Edit, Delete or Report. A like count with a heart sits on the bubble's corner.
- Replies are indented with smaller avatars and a thin thread line. The first two show; the rest fold into
  **View N more replies**. Replies always run oldest first.
- Sorting: **Most relevant** (likes, then replies, then newest), **Newest**, **Oldest**.
- The composer shows **Replying to @name ✕** and focuses the input. On their own confession, the confessor
  sees the Author / username switch.
- Loading shows skeleton rows. The empty state invites the first comment.

### Stage 2 decisions already agreed

- Photo: JPEG, PNG or WebP picked on the phone, re-encoded on the phone as JPEG of at most 1600 px.
  Voice: up to 60 seconds, as WebM/Opus, Ogg/Opus or MP4/AAC, whichever the phone records.
- Stored privately next to confession media, at `comments/<commentId>`, with the same type and first-bytes
  checks. Served by `GET /confessions/:id/comments/:commentId/media` (byte ranges) only while the comment
  and confession are published.
- Live at once, reportable, alerts admins with **Remove**; removal deletes the file.
- If the phone's Telegram blocks the microphone, the mic button hides.
- Stage 2 gets its own plan and deploy.

## Constraints

- Every new string in English and Amharic. In the Mini App and bot, "confession" is ምስጢር and "comment" is
  አስተያየት; the console keeps its own words.
- Tests use made-up Telegram IDs; the owner's ID and email never appear in code, tests or commits.
- The local `.env` points at the production database: no writes from local runs.
- `prisma generate` fails with EPERM on Windows while the dev servers run, and the dev servers must not be
  stopped without the owner. Before generating the client for the new columns, check whether they run and
  ask the owner if they do.
- Each commit, deploy and push needs the owner's yes.

## Left to the builder

- Component structure inside the comment sheet, CSS names, icons, and the skeleton design.
- How the link from **View reply** opens the comments and highlights the reply.
- Whether old phone-only likes are dropped or sent to the server once (dropping is acceptable).
