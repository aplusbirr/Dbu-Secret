# Auto-post switch: admins approve confessions unless they turn it on

## Why

Confessions currently go live the moment a Telegram user sends them. The
owner wants admins to approve each confession first, so harmful posts never
reach the feed or every subscriber's chat. Admins also want to choose: a
switch in the staff console turns automatic posting on or off.

## Goals

- A new **Auto-post** section in the staff console (`apps/admin`) with one
  On/Off switch. Only admins and super admins can open it and change it;
  each change is written to the audit log.
- **Off** (the setting right after this ships, and whenever the setting is
  missing or unreadable): every new confession, from the bot or the Mini App,
  is created as `pending` with no number and waits in the Queue. Approving it
  in the console publishes it the way it does today (number, author's
  message, subscribers' alert).
- **On**: a confession from a verified Telegram account publishes at once,
  as it does today. A confession from a plain browser still waits for review.
- Turning the switch On does not publish confessions already waiting.
- The posting limit (3 in 10 minutes, 10 in 24 hours per Telegram account)
  applies in both modes, checked under the numbering lock.
- Words match the mode:
  - Bot: the review screen's button reads "✅ Submit for review" when Off and
    "✅ Publish confession" when On. After sending, the bot says "Submission
    received … waiting for review" (Off) or "Published" (On).
  - Mini App composer: "Send for review" unless the app is in Telegram and
    Auto-post is On ("Publish anonymously"). The success screen follows the
    status the server returned. A Telegram user whose post waits also gets
    the bot's "Submission received" message (restored from before Copilot's
    change).
  - Texts that promised instant posting (Mini App banner, rules sheet, bot
    welcome and rules) say something true in both modes.
- The Queue page shows a line saying whether Auto-post is on or off.
- "My confessions" asks the server for the real status and number of the
  user's own posts, so an approved post shows "Published" with its number.

## Non-goals

- Publishing the waiting queue in bulk when the switch turns On.
- Changing the review dialog, the alert layouts, or the approve flow.
- Per-category or per-user rules, schedules, or automatic content filters.
- The Mini App's local demo admin screen (`apps/miniapp/src/components/Admin.tsx`).

## Anti-goals

- A confession going live without approval while the switch is Off, through
  any path (bot, Mini App, a retried or double-tapped send).
- The switch "failing open": if the setting can't be read, the server treats
  Auto-post as Off.

## Approaches

1. **Setting stored in the database, flipped from the console** (chosen).
   Takes effect on the next post, on every server instance, with no deploy.
2. Environment variable. Rejected: it can't be changed from the console and
   each change needs a redeploy.
3. A per-post "skip review" choice. Rejected: not what was asked; the owner
   wants one rule for everyone.

## Decided by the owner

- The switch exists, admins control it, and it starts **Off**.
- Off means an admin must approve each confession before anyone sees it.

## Builder's calls (made by Claude, open to correction)

- Storage: one row in the existing `bot_menu_settings` table, id
  `publishing`, config `{ "autoPublish": boolean }`, read and written with raw
  SQL like the bot menu. No schema change and no client regeneration.
- Staff API: `GET /api/v1/staff/publishing` (any active staff, for the Queue
  line) and `PUT /api/v1/staff/publishing` (admins and super admins). Audit
  actions `auto_publish_on` and `auto_publish_off`, entity `publishing`.
- Public API for the Mini App: `GET /api/v1/confessions/settings` returns
  `{ autoPublish }`; `GET /api/v1/confessions/mine` returns the caller's own
  posts' `id`, `status` and `confessionNumber` (newest 100).
- In "My confessions", `published` shows as Published; `rejected` and
  `removed` show as Not published; every other status shows as In review.
- Browser posts are never rate-limited per author (their identity is free to
  change) and always wait for review, as today.
