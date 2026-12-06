# DBU Confessions

Anonymous confession platform for Debre Birhan University: a Telegram Mini App for students, bot intake, moderated publication to a Telegram channel, discussion-group comments, reactions, and an admin dashboard (English/Amharic).

## Layout

```
apps/       miniapp (Telegram Mini App) · bot (Telegraf) · api (Fastify) · admin (Vite + React)
packages/   shared · database (Prisma) · validation · types
prisma/     schema.prisma
```

## Quick start

```bash
npm install                   # npm workspaces (apps/*, packages/*)
docker compose up -d          # Postgres
cp .env.example .env          # fill in secrets
npm run db:migrate            # prisma migrate dev
npm run db:seed
npm run dev                   # Telegram Mini App on 0.0.0.0:3000 (root vite config serves apps/miniapp)
npm run dev:admin             # admin dashboard on :5173
npm run dev:bot               # Telegram bot (polling)
npm run dev:api               # API on :4000 (run alongside for the dashboard data)
```

The staff console is available at `http://localhost:5173/admin/` while the admin workspace dev server is running.

## Platform Overview

- Monorepo with shared Prisma database schema (`users`, `categories`, `confessions`, `admins`, `reports`, `reactions`, `publications`, `moderation_actions`, `audit_logs`, `comments`, `comment_likes`, `bot_menu_settings`, `broadcast_drafts`).
- API (`apps/api`): Fastify serverless bundle (`api/index.mjs`) with `/health`, staff JWT auth (`/api/v1/auth/*`), confessions/media/reactions/comments (`/api/v1/confessions/*`), moderation & broadcast drafts (`/api/v1/moderation/*`), reports, analytics, staff management, profile aliases, and Telegram webhook (`/api/v1/telegram/webhook`).
- Bot (`apps/bot`): `/start`, `/menu`, `/submit`, `/lang_am`, `/cancel`, `/admin`, inline moderation shortcuts, anonymous reply prompts, and publication/comment notifications.
- Mini App (`apps/miniapp`): Telegram WebApp SDK, English/Amharic UI, light/dark themes, feed & browse search, icon-rich confession composer with image/video upload, live comment threads, 3D custom vector Avatar Studio (58 characters including students & Ethiopian heritage), referrals, and embedded `/admin/` Staff Console for authorized Telegram admins.
- Admin Console (`apps/admin` at `/admin/`): Role-based staff dashboard (`Overview`, `Queue`, `Reports`, `History`, `Replies`, `Auto-post`, `Cleanup`, `Users`, `Staff`, `Broadcast`, and `Bot buttons`).

### Mini App media attachments

Confessions accept one optional JPG/PNG/WebP image (10 MB) or MP4/WebM video (20 MB), with a 10–10,000 character caption. Attachments are stored privately in Neon Object Storage (bucket `confession-media`), one object per confession at `confessions/<id>`, without original filenames. Inside Telegram the Mini App uploads the file straight to the bucket through a short-lived signed link, then submits the confession with a signed upload token. The API checks the file's size, type and first bytes before accepting it, and deletes anything that fails. In a regular browser (anonymous device identity) the file travels inline with the submission instead, so on Vercel it must fit the 4.5 MB request limit. Staff see pending attachments in the console through signed links, and published media plays with byte ranges. Without bucket settings, or with `MEDIA_STORAGE=disk`, files are kept in `MEDIA_DIR` (default `var/confession-media`). Files can contain identifying details or metadata; the composer warns users and does not promise metadata removal. Automatic channel publication is not implemented.

### Confession approval and Auto-post

Admins decide whether confessions need approval with the **Auto-post** switch on the staff console's **Auto-post** page (the bot's staff console links to it too). It starts **Off**. Only admins and super admins can open the page and change the switch, and each change is recorded in the audit log as `auto_publish_on` or `auto_publish_off`. The setting is stored in the `bot_menu_settings` table under the id `publishing`. If it is missing or can't be read, the server treats Auto-post as off.

- **Off (the default):** every new confession waits in the Queue as `pending`, without a number. This covers the Telegram bot, the Mini App inside Telegram, and a browser. Admins get a Telegram alert with Approve and Reject buttons, and a Telegram author is told the post is waiting. Approving it in the console publishes it: it gets its number, the author is told, and subscribers get the usual alert.
- **On:** confessions from the Telegram bot and from the Mini App inside Telegram publish to the feed at once, after validation. A confession sent from the Mini App in a regular browser still waits in the Queue, because a browser identity is a random device ID that costs nothing to change.

Turning Auto-post on does not publish confessions that are already waiting; approve or reject those in the Queue. The bot and the Mini App check the setting when a confession is sent, and their buttons match it: **Publish confession** or **Submit for review** in the bot, **Publish anonymously** or **Send for review** in the Mini App. The Queue shows whether Auto-post is on. The Mini App's **My confessions** picks up approvals the next time it opens.

A Telegram account may send at most 3 confessions in 10 minutes and 10 in 24 hours (`POSTING_LIMITS` in `packages/database`). This stops one account flooding the Queue, the feed and every subscriber's chat, and it applies whether the posts publish at once or wait. A refused post keeps its draft so it can be sent later. Browser posts always wait for approval, so they have no such limit. Authors can delete their own confession while it waits for review or after it is published, and can edit it only while it waits. Deleting a published confession takes it out of the app, but alerts the bot already sent to subscribers stay in their chats. Comments and replies are visible immediately. Students can report a confession or comment, and admins can review reports and remove content that breaks the rules. Automatic posting to a separate Telegram channel is not implemented.

### Comments and replies

Each published confession has a comment thread in the Mini App, laid out like Facebook's. Replies sit one level deep under the comment they belong to; a reply to a reply stays in that thread and starts with an **@name** chip naming the person it answers. Comments sort by **Most relevant** (most likes, then most replies), **Newest** or **Oldest**, and a thread with more than two replies shows the first two and a **View N more replies** link. Anyone in the app can like a comment; the count is shared, and each account counts once (`comment_likes`). On their own confession, the confessor comments as **Author** by default, which keeps their display username hidden; the composer's **Comment as** switch lets them use their username instead. Removing a comment also hides its replies.

Comments are a live conversation. While the comments are open and the app is on screen, new comments and replies appear on their own within a few seconds, with a short highlight; someone reading further down keeps their place. The app checks every 5 seconds and stops while the comments are closed or the app is in the background. Every comment loads: the first 20 threads show, and **View more comments** shows the next 20. A comment can be up to 2,000 characters, in the app and in the bot. To stop flooding, one account can post at most 15 comments in any minute (the app and the bot together). Past that, the comment is refused with "You're commenting very fast. Wait a moment, then send it again." and the draft stays, so it can be sent again. Edits and likes don't count.

The bot messages Telegram users when someone comments on their confession, and when someone replies to their comment: **💬 New reply to your comment**, with **👀 View reply**, which opens the Mini App at that reply (`?post=<n>&comment=<id>`), and **💬 Reply**, which takes an answer in the chat and posts it in the same thread. Replies to the same comment that arrive within 10 minutes of each other send one notice, not one each. Telegram writers also get a confirmation that their comment was posted. Replying to your own comment, or commenting on your own confession, sends no other notice, and comments written in a regular browser message nobody. The **Reply** button on a publication alert still posts a comment on the confession itself.

In the console, the **Replies** page and each History card show which comment a reply answers (**↳ Reply to @name** with the start of that comment) and mark comments **Posted as Author**.

Photo and voice comments are not available yet: the composer shows its photo and microphone buttons only in the demo feed, until a later stage adds real uploads.

### Telegram publication alerts

Users who start the Telegram bot get a direct message when a confession is published. It includes a short excerpt, a button to read the confession in the Mini App, and a **Reply** button that lets them answer with an anonymous comment. The author also receives their own publication confirmation. Telegram only permits the bot to message users who have started it, and users can stop messages by blocking the bot. Set `MINIAPP_URL` on the API service to override the default Mini App link.

Admins get a Telegram alert for every new confession. A published one links to the post in the Mini App and to the console's History tab, where it can be removed; a confession waiting for review has Approve and Reject buttons. Admins also get report alerts. Set `ADMIN_TELEGRAM_IDS` to a comma-separated list of admin Telegram numeric IDs on the API and bot services. Set `ADMIN_URL` to the public staff-console URL if it differs from the default.

Staff can send a custom Telegram announcement from the **Broadcast** tab in the admin console. Select all users or an English/Amharic audience, preview the title and message, confirm the send, and watch live progress with delivered/failed counts. Only users who have started the bot are included.

The Mini App syncs one unique display username to the account when it opens in Telegram, so the same account keeps its username across sessions and devices. This anonymous display name is separate from the real Telegram profile. The console's **Users** tab tells real Telegram accounts from web visitors. A Telegram account was verified by Telegram, through the Mini App's signed launch data or the bot. A web visitor opened the app in a plain browser with a random device ID, so nobody vouches for them, and a ban on one lasts until that browser's data is cleared. Each Telegram row shows the person's name and @username, which the app saves from Telegram's signed launch data (the bio and photo are never stored), so admins can see who is behind an account without opening a lookup. The tab has counts for each kind, search by @username, name or Telegram ID, status filters, each account's post record, and ban/unban controls. **Message** opens the person in the admin's own Telegram app, and **Send via bot** delivers a message from the bot (the person has to have started it); both are for admins only, and a bot message is recorded in the audit log as `message_user`. **Profile** asks Telegram, through the bot, for the bio and photo behind an account; every lookup is recorded in the audit log. In the review dialog, admins also see which Telegram account sent the post (name, @username and ID) and can message them, or ban the sender; moderators only see the sender's track record, never who they are. These controls and custom broadcasts are available to admins and super admins. Moderators keep the moderation and report tools, and never see who sent a post. The Mini App's privacy screen tells students that admins can see their Telegram name and username and can message them. The seeded super admin can use **Staff access** to create moderator/admin accounts, update their roles, deactivate/reactivate access, and review the audit log; super admin accounts are protected from changes in this screen. Deactivated staff accounts lose access immediately, including existing sessions.

### Production deployment (Vercel + Neon)

- **Vercel** serves the Mini App at `/`, the staff console at `/admin/`, and the API as one serverless function (`api/index.mjs`, built by `npm run build:api`). `vercel.json` holds the build command and the routes.
- **Neon** provides PostgreSQL and the Object Storage bucket for attachments.
- The staff user list and public feed are paginated; this is a reasonable foundation for 10,000 registered accounts, not a measured guarantee of 10,000 concurrent sessions. Concurrent capacity depends on the deployed Vercel and Neon plans and should be verified with a production-like load test.
- **The Telegram bot** polls Telegram, so it runs outside Vercel, on an always-on machine. Run it with `npm run start:bot`; `npm run dev:bot` restarts on every file save and is meant for development. Run exactly one copy: when two copies poll with the same token, Telegram rejects one of them with `409 Conflict`.

Deploy the latest commit with:

```bash
npm run deploy              # checks, deploys HEAD to production, then checks /health
npm run deploy -- --check   # the same checks, without deploying
```

The script copies the last commit into a clean folder, so uncommitted changes and `.env` are never uploaded; it lists anything it leaves out. It runs the typecheck, the tests and both builds on that copy, starts the built API once, deploys with the Vercel CLI (run `vercel login` and `vercel link` once beforehand), then confirms `/health`. `.vercelignore` also keeps `.env` files out of a manual `vercel deploy`.

Production settings live in Vercel (`vercel env ls production`): `DATABASE_URL` (pooled) and `DIRECT_URL`, `JWT_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `MINIAPP_URL`, `ADMIN_ORIGIN`, `VITE_ADMIN_IDS`, and the bucket settings `MEDIA_S3_ENDPOINT`, `MEDIA_S3_ACCESS_KEY_ID`, `MEDIA_S3_SECRET_ACCESS_KEY` and `MEDIA_S3_REGION`. Vercel reserves the `AWS_*` names, so the API reads the bucket settings under `MEDIA_S3_*`; locally, the `AWS_*` values written by `neon env pull` work as they are. `/health` answers `{"ok":true,"media":"object-storage","background":"wait-until"}` in production: attachments are in the bucket, and Telegram messages started by a request can finish after its response (Vercel freezes a function once it has responded, so they are handed to Vercel's `waitUntil`). Changing a `VITE_*` setting needs a redeploy.

`render.yaml` describes an earlier Render setup (API plus bot worker) that is not in use.

Local development needs PostgreSQL. Start it with `docker compose up -d`, copy `.env.example` to `.env`, set `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, and `TELEGRAM_BOT_TOKEN`, then run `npm run db:migrate` and `npm run db:seed`.
