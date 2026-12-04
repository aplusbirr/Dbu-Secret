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

## Status (Phase 1 skeleton)

- Monorepo, base configs, Prisma schema for users / categories / confessions / admins / reports / reactions / publications / moderation_actions / audit_logs.
- API: `/health`, `/api/v1/auth/login`, confession list + moderation queue + open reports + analytics summary (JWT-guarded), Telegram webhook stub with secret check.
- Bot: `/start`, `/menu`, `/submit`, `/lang_am`, `/cancel` with a basic submission flow and pending-status intake.
- Mini App (`apps/miniapp`): Telegram WebApp SDK, theme-driven CSS variables, feed with category filters and reactions, composer with MainButton/BackButton and haptics, profile with language switch (EN/አማርኛ). It uses verified Telegram `initData` in Telegram, or a persistent anonymous device ID in a regular browser.
- Admin: summary dashboard reading the analytics endpoint.

### Mini App media attachments

Confessions accept one optional JPG/PNG/WebP image (10 MB) or MP4/WebM video (20 MB), with a 10–10,000 character caption. Uploads accept verified Telegram initData or the browser's anonymous device identity, validate file signatures and enter the pending moderation queue. Media is stored privately in `MEDIA_DIR` (default `var/confession-media`, relative to the API working directory), keyed by confession ID without original filenames. Mount persistent storage at this path for deployment and back it up with the database; no schema migration is required. The submission route allows a 29 MB JSON body for base64 media; any reverse proxy must allow the same request size. Published media supports HTTP byte ranges; pending attachments are accessible only with an admin JWT. Files can contain identifying details or metadata; the composer warns users and does not promise metadata removal. Automatic channel publication is not implemented.

### Telegram publication alerts

Users who start the Telegram bot are registered for a breaking-news-style direct message when a confession is published. The alert includes a short excerpt and a button to open the Mini App; the author continues to receive their separate publication confirmation. Telegram only permits the bot to message users who have started it, and users can stop messages by blocking the bot. Set `MINIAPP_URL` on the API service to override the default Mini App link.

Admins can also receive new-submission alerts in Telegram. Set `ADMIN_TELEGRAM_IDS` to a comma-separated list of admin Telegram numeric IDs on both the API and bot services. The alert's **Review & decide** button opens the staff console directly on that confession; sign in if prompted, then approve or reject it in the review dialog. Set `ADMIN_URL` to the public staff-console URL if it differs from the default.

Staff can send a custom Telegram announcement from the **Broadcast** tab in the admin console. Select all users or an English/Amharic audience, preview the title and message, confirm the send, and watch live progress with delivered/failed counts. Only users who have started the bot are included.

The console's **Users** tab supports Telegram ID lookup, account status filters, submission history, and ban/unban controls; these controls and custom broadcasts are available to admins and super admins. Moderators retain moderation/report tools. The seeded super admin can use **Staff access** to create moderator/admin accounts, update their roles, deactivate/reactivate access, and review the audit log; super admin accounts are protected from changes in this screen. Deactivated staff accounts lose access immediately, including existing sessions.

### Production deployment (Neon + Render + Vercel)

The Vercel deployment serves the Mini App frontend. The Render Blueprint in `render.yaml` defines a Fastify API and a polling bot worker; Neon provides PostgreSQL. Render Starter services and the persistent media disk are paid resources. Review the current provider pricing before creating them.

1. Push this repository to a Git provider and create a Neon PostgreSQL project. Configure Render from the repository's `render.yaml`.
2. Set `DATABASE_URL` to Neon's pooled connection string and `DIRECT_URL` to its direct connection string on both Render services. Set `TELEGRAM_BOT_TOKEN` on both services using a newly rotated BotFather token; do not commit secrets. Render generates `JWT_SECRET` and `SEED_ADMIN_PASSWORD`.
3. After the first API deploy, configure the Vercel project's production `VITE_API_URL` as `https://dbu-secret-api.onrender.com/api/v1` and redeploy the frontend.
4. Open Render's API service environment settings to retrieve and securely store the generated admin password. Keep the API, bot, and database running for live submissions, moderation, and notifications.

Local development needs PostgreSQL. Start it with `docker compose up -d`, copy `.env.example` to `.env`, set `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, and `TELEGRAM_BOT_TOKEN`, then run `npm run db:migrate` and `npm run db:seed`.
