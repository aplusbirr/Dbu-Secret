# Live, unlimited comments — design

Date: 2026-12-06. Follows Stage 1 of the Facebook-style comments (`2026-12-06-facebook-style-comments-design.md`, shipped as `7017cc4`).

## Intent

The owner wants the comment section to be a real conversation: "people can reply and talk as they want, no limit, talk on comment". Stage 1 already lets anyone reply to any comment or reply, as often as they like, with no approval. Three walls still stop a conversation:

1. Only the first 200 comments of a post load (`take: 200`, oldest first), so later comments are saved but never shown.
2. Nothing updates while the comments are open, so to see an answer a person has to close and reopen the sheet.
3. A comment can be at most 600 characters in the app. The bot has no cap at all, so the two disagree.

Success: two or more people can talk under a post for as long as they like. New comments and replies appear for everyone within a few seconds, no comment is ever hidden by a cap, and a full paragraph fits.

## Decided with the owner

- New comments appear live while the comments are open.
- Every comment loads, not just the first 200.
- Comments may be up to **2,000 characters**, in the Mini App, the API (create and edit) and the bot.
- A hidden **flood guard**: one account may post at most **15 comments in any 60 seconds**, across the Mini App and the bot. Real people never notice it; a spam script can't bury a post. (The owner chose this over "no guard" and "no limits at all".)

## Goals

- **Live arrivals.** While the comment sheet is open and the app is on screen, it checks for new comments every **5 seconds** and shows them without a reload.
  - A new top-level comment appears where the current sort puts it. Like the viewer's own new comment today, it counts as unranked under "Most relevant", so it goes to the top.
  - A new reply appears inside its thread. If the thread is folded, its "View N more replies" count grows instead.
  - Each arrival gets a short, soft highlight. The view must not jump under someone who is reading or typing.
  - The card's comment count follows the new total.
- **No comment is missed or shown twice.**
  - Each check asks for comments created since the last check, minus a **30-second overlap**. The overlap covers slow database commits and clock rounding.
  - The app ignores ids it already has.
  - When many comments arrive at once (more than one page), the app keeps asking until it has them all.
  - The server's clock, sent with each answer, sets where the next check starts. The phone's clock is never used.
- **Everything loads.**
  - The comment list is fetched in pages of 200 (keyset paging on creation time, then id), and the app fetches every page when the comments open.
  - The sheet then shows **20 threads at a time**, with a **"View more comments"** button, so a long conversation stays fast on a phone. Threads always render whole; their replies keep the existing two-shown fold.
  - A live arrival never pushes a visible thread behind "View more comments". The number of threads shown grows by one for each new top-level comment that lands among them.
  - Demo threads (the phone-only examples) never poll.
- **Flood guard.**
  - Before saving a comment, the server and the bot count the account's comments from the last 60 seconds, all statuses and all confessions. At 15 or more, they refuse.
  - The Mini App shows "You're commenting very fast. Wait a moment, then send it again." in the reader's language and keeps the draft and the reply target.
  - The bot answers the same in the user's language and keeps the reply open, so sending again works.
  - Edits and likes don't count.
- **2,000 characters.**
  - The API refuses longer comments on create and edit with "Comments must be 2,000 characters or fewer."
  - The composer counter and the edit box allow 2,000.
  - The bot refuses a longer reply with a localized message and keeps the reply open.

## Non-goals

- Photo and voice comments (Stage 2 of the earlier design).
- Live like counts and live removal of deleted comments. Both refresh when the comments are reopened.
- Typing indicators, read receipts, deeper nesting than one level. Replies stay grouped under their comment with @names, as in Stage 1.
- Real comments in the feed card's latest-comment preview.
- Paging in the console's per-confession replies panel. The console's Replies page already pages.

## Anti-goals (failure even if it "works")

- The list jumping while someone reads or types, or a reply box losing its draft when new comments arrive.
- A refused comment (flood guard, length, network) losing what the person wrote.
- Polling while nobody is looking: no checks when the sheet is closed or the app is in the background. On return, check once right away.
- Old cached app versions breaking. A request without the new parameters still gets the first 200 comments in today's shape. New response fields are additions only.

## Approaches

- **Live updates**
  - **Chosen:** short polling every 5 seconds while open and visible, asking only for new comments. It needs no new infrastructure and fits the Fastify API running as Vercel functions and Neon Postgres. One indexed query per check, only while someone is looking.
  - **Rejected:** a push connection (WebSockets or server-sent events on Vercel functions). It costs more compute for connections held open, adds a moving part, and shows no visible gain at this size.
  - **Rejected:** Neon live queries. A new product with its own auth setup, too much for this need.
- **Loading everything**
  - **Chosen:** the app fetches every page up front, then shows threads 20 at a time. Sorting ("Most relevant", "Newest", "Oldest") and threading stay exact because they see every comment.
  - **Rejected for now:** server-side thread paging with server ranking. It is far more complex, and posts rarely pass 200 comments.
- **Flood guard**
  - **Chosen:** count the account's recent comments in the database at send time. It works across serverless instances with no new storage.
  - **Rejected:** an in-memory limiter, which doesn't hold across instances.

## Constraints

- **Visibility.** Keep the Stage 1 visibility rule everywhere (`status: 'published'` and the thread's top-level comment published), including the new "since" and paging queries and the comment counts.
- **Copy.** English and Amharic for every new string. The Mini App maps the flood-guard refusal by its error code to its own copy, because server messages are English only.
- **Tests.** Tests mock `@dbu/database` with explicit exports. Shared numbers (2,000 and 15 per 60 s) must come from a package that tests load for real, never as a new `@dbu/database` export, so a missing mock can't silently drop the guard.
- **One source for the numbers.** The Mini App doesn't depend on any `@dbu/*` package, so it keeps its own 2,000 constant, and a test fails if the two disagree.
- **Clean commits.** Other writers work in this folder. Commit only this work's files, as in Stage 1.

## Left to the builder

- Exact parameter names and response fields, for example `since`, `cursor`, `nextCursor`, `asOf`, `hasMore`.
- Where the shared constants live, as long as both the API and the bot read the same ones.
- How the highlight and "View more comments" look, matching `comments.css`.
- Whether the bot's refusal texts reuse existing copy patterns.
