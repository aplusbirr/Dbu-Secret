# Outreach: templates, saved drafts, and bot button styles

## Why

Broadcast and Bot buttons start admins from empty fields, and Bot buttons
gives no preview. The user asked for these pages to be "more professional
and easy", with drafts to customize. They chose A + B: ready-made templates
plus saved drafts that the whole team can use.

## Goals

**Broadcast**
- **Templates:** a row of ready starters, written in English and Amharic:
  Welcome, Exam week, Rules reminder, New feature, Maintenance, Event, and
  Thank you. Picking one fills the title and message for the selected
  audience: English, Amharic, or for All users both languages, English
  first. Templates use bracketed blanks such as `[date]`. Any blank still in
  the text is listed as a warning above Send. It does not block sending.
- **Saved drafts:** "Save draft" stores the title, message and audience on
  the server, where every admin sees them. Each saved draft shows its title,
  the start of its message, its audience, and who last edited it and when.
  It can be opened, which loads it into the form, or deleted after a
  confirmation. While a draft is open, the form shows its name, and "Save
  draft" updates it. "Save as new" and "New message" are also available.
  When the form differs from the opened draft, it shows "Unsaved changes".
- **Clearer layout:**
  - Audience is chosen with buttons that show recipient counts, instead of
    a select box.
  - The preview looks like a Telegram message and shows the
    "✨ Open DBU Secret" button that is actually sent.

**Bot buttons**
- **Styles:** Default, Minimal, Clean (no emoji), and Exam season. Applying
  one fills the form. Nothing is saved until Save.
- **Live preview:** shows the bot's menu exactly as the bot lays it out.
  The rows are: Open; Write; Privacy and Help; Channel and Language. It has
  an English/Amharic switch.
- Each row shows how many characters its label uses (64 at most). The page
  shows "Unsaved changes". If both Open and Write are off, it shows a
  warning and Save is disabled, matching the server's own rule.

## Non-goals

- Sending each user a broadcast in their own language. A broadcast is still
  one message for the chosen audience.
- Scheduling broadcasts.
- Adding new bot buttons, or changing their order.
- Templates that admins can edit. Templates live in the code; the team's
  own text goes in saved drafts.

## Must not happen

- Moderators seeing or changing drafts. Drafts follow the broadcast rule:
  admins and super admins only.
- A template or draft sending anything on its own. Sending still needs the
  confirm box and the Send button.

## Approaches considered

- **A. Templates only.** Nothing new is stored.
- **B. Saved drafts only.** Needs a database table.
- **A + B.** **Chosen** by the user.

## How (decided)

- **New table:** `BroadcastDraft` (`broadcast_drafts`), with `id`, `title`
  (up to 100 characters), `message` (up to 3,900), `audience`
  (`all` | `en` | `am`), `updatedBy` (the admin's username), and
  `createdAt` / `updatedAt`. Vercel's build already runs `prisma db push`,
  which creates the table.
- **New routes file:** `apps/api/src/routes/broadcastDrafts.ts`, at
  `/api/v1/moderation/broadcast/drafts`. It supports GET (list, newest
  first), POST (create), PUT `/:id` (update) and DELETE `/:id`. All
  require an admin. A draft needs a title or a message. There is a limit of
  50 drafts; past that, saving returns 409. Each change is audit-logged as
  `create_broadcast_draft`, `update_broadcast_draft` or
  `delete_broadcast_draft`.
- **UI files:**
  - `apps/admin/src/outreach.ts` holds the template and style data.
  - `apps/admin/src/Outreach.tsx` holds the template picker, drafts panel,
    Telegram preview, and bot menu preview and styles.
  - `App.tsx` keeps the existing broadcast and bot menu state and wires
    these pieces in.

## Left to the builder

- The exact wording of the templates, the visual details, and the
  breakpoints.
