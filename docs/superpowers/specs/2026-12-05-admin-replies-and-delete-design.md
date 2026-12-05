# Admin: see replies, remove them, delete confessions

## Why

Some people use replies to bother confession writers. Admins need to see
replies together with who wrote them, so they can remove a bad reply and
ban the person. They also need to delete a published confession.

## Goals

- A new **Replies** tab in the admin dashboard (`apps/admin`). It lists the
  newest replies from all confessions, newest first.
- Each reply shows who wrote it (Telegram name, @username, ID, or "Browser #…"
  for web visitors), whether they are banned, when they wrote it, and which
  confession it is on (number plus a short snippet).
- Actions on each reply: **Remove reply**, **Ban / Unban** the writer, and
  **All replies by this person** (filters the list to that writer).
- The list can be filtered to visible or removed replies, and it has pages.
- In **History**, each published confession gets **Replies (n)**, which opens
  its replies inline with the same actions, and **Delete**.

## Non-goals

- Erasing data for good. Delete and remove only hide things. The record stays
  and the action goes in the audit log.
- Editing replies, or warning a user by message from the reply. The Users tab
  already has messaging.
- Changes to the Mini App's built-in demo admin screen
  (`apps/miniapp/src/components/Admin.tsx`).

## Must not happen

- Moderators seeing who wrote a reply. The Replies tab, the reply list
  endpoints, Delete, and Remove are for admins and super admins only.
- Deleting something with a single tap. Every destructive action asks for
  confirmation first, like the existing ban button does.

## Approaches considered

- **A. Per confession only.** Replies are reachable only from each confession
  in History. It needs no new server code, but finding one person who bothers
  many writers means opening confessions one by one.
- **B. A Replies tab plus the per-confession view.** One new endpoint.
  **Chosen** by the user, because the goal is to spot the people who bother
  others.

## How (decided)

- **Server:** add a new endpoint, `GET /api/v1/staff/comments`. It takes
  `status` (`published` | `removed` | `all`), an optional `userId`, and
  `page`, with 25 replies per page. It is admin-only and writes an audit log
  entry (`view_comments`). It returns the same commenter shape as the
  existing `GET /staff/confessions/:id/comments`, plus the confession's id,
  number, status, and a short snippet.
- **Server:** `GET /moderation/history` also returns how many visible
  replies each confession has.
- **Reused (already written, not yet committed):**
  `GET /staff/confessions/:id/comments`,
  `POST /staff/comments/:id/remove`, `POST /staff/confessions/:id/remove`,
  and `POST /staff/users/:id/ban`.
- **UI:** the new section is `replies`, in the moderation nav group. It is
  gated like `users` (`canManageUsers`). All text is in English and Amharic,
  like the rest of the dashboard. Confirmations use `window.confirm`, which
  is the existing pattern.

## Left to the builder

- The exact card layout and styling. Reuse the existing `mod-decided`,
  `managed-user`, and `report-*` styles where they fit.
- The snippet length and the empty-state wording.
