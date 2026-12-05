# Admin alerts for new confessions: design

**Date:** 2026-12-05. **Status:** approved. The owner chose "View buttons only" from a mockup of the alert.

## Why

The owner reviews confessions from Telegram on their phone. Today's alert is a short teaser:

- the category;
- the first 200 characters;
- one "Open review" button;
- a photo or video shows only as "📎 Attachment".

They want to see everything about a new confession in the bot. That means:

- the real attachment;
- every detail about the post and who sent it;
- buttons that open each part of the staff console.

## Goals

- **One alert format for every submission,** whether it came from the bot's chat, the Mini App in Telegram, or a web visitor.
- **The attachment appears in Telegram** as a real photo, video or GIF. If Telegram refuses it, the file is sent as a document. If that fails too, the alert says the file is in the console.
- **Full details in the alert:**
  - the reference: the first 6 characters of the confession id, uppercase, which the student also sees;
  - the submission time in Addis Ababa time;
  - the category in English and Amharic;
  - the language;
  - where it was sent from;
  - the attachment's type and size;
  - how many confessions are waiting, and how many reports are open;
  - the full text, never cut. A long text continues in further messages.
- **The author, for admins:**
  - the name students see;
  - the Telegram @username, name and ID;
  - when they joined, and whether they are banned;
  - their history (sent, published, rejected, removed, waiting) and the reactions they have received.
- **Buttons that open the console at the right place:**
  - Review this confession;
  - the author's account;
  - their replies;
  - Queue, with its count;
  - Reports, with its count;
  - Overview;
  - History.
- **An `/admin` command** for Telegram IDs on the admin list. It shows every console section as buttons, with live counts. Admins also get a "🛡️ Staff console" row in their own /start menu.

## Non-goals

- Publishing, rejecting or asking for changes from Telegram. Decisions stay in the console, where the login records who decided.
- Changing the user-facing "New confession published" broadcast.

## Anti-goals

- Moderators' view must not change. The alert goes only to the Telegram IDs on the admin list (`ADMIN_TELEGRAM_IDS`, or `VITE_ADMIN_IDS` as a fallback), the same list as today.
- A failed alert must never fail or slow a submission. Alerts run in the background (`inBackground`), and every Telegram call is best effort.
- Telegram's webhook must answer quickly, so alerts for bot submissions also run in the background.

## Approaches considered

1. **View buttons only (chosen).** The buttons open the console at the right place.
2. **Also decide in Telegram.** This adds Publish, Ask for changes and Reject buttons, and needs Telegram accounts linked to staff logins. The owner declined it as more work and more risk.

## Decided how

- **The alert is built in one place in the API:** `apps/api/src/adminAlerts.ts`. Mini App submissions call it directly. The bot reaches it through a new `createBot` option, `onConfessionSubmitted`, which the webhook route passes in. A bot run on its own (polling, without the API) keeps its old short alert as a fallback.
- **The attachment is uploaded as bytes,** read from the bucket. Sending it by URL would limit photos to 5 MB, and the app allows 10 MB. After the first admin's upload, the file id Telegram returns is reused for the other admins.
- **Fitting the alert into messages:**
  - With an attachment, if the whole card fits Telegram's 1,024-character caption limit, the alert is one message: the media, the card as its caption, and the buttons.
  - Otherwise the media goes first with a short caption. The card follows in messages under 3,500 characters, with the buttons on the last one.
- **The buttons are URL buttons into the console,** not Mini App buttons. On a phone they open in the browser, which already holds the console login.
- **New console deep links:**
  - `?section=<name>` opens that section, if the account's role allows it; otherwise the console opens Overview.
  - `&search=<text>` prefills the Users search.
  - `&user=<id>&name=<label>` filters Replies to one person.
  - The existing `?review=<id>` stays.

## Left to the builder

The exact wording, the emoji, and the order of rows.
