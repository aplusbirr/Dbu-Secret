# Mini App checks in this sandbox

- The public preview host (`preview-check.vercel.run:3000`) returns 403 from the browser tool here; render the built bundle via the `file` argument of the browser tool instead.
- ES modules and `/assets/` paths fail over `file://`. Working recipe: `vite build`, then inline the JS as `import "data:text/javascript;base64,..."` and the CSS as `<style>` into one `standalone.html` (see `apps/miniapp/preview-check/`, gitignored).
- `file:` renders ignore interaction steps (click/fill); they only assert text. To exercise real flows (open a sheet, pick an avatar, save, reload), use `browser_pane`: `navigate http://127.0.0.1:3000`, then `find`/`click`/`type`/`screenshot` by CSS selector. It reaches the dev server even though the browser tool does not.
- Seed state for a render by writing `localStorage` keys before the bundle loads: `dbu-mini:avatar-look` (`{emoji, theme}`), `dbu-mini:alias`, `dbu-mini:claimed-aliases`, `dbu-mini:own-aliases`.
- Deep links: write a variant file that calls `history.replaceState(null,'','?tab=profile')` before the bundle loads to open the You tab (also `?compose=1`).
- Headless file-input uploads are not exercisable; seed `localStorage['dbu-mini:avatar']` with a `data:image/*` URL to test the avatar-set state.
- `pnpm --filter @dbu/miniapp typecheck` fails with ERR_PNPM_PACKAGE_MANAGER_NO_IMPORTER (lockfile importer mismatch); use `cd apps/miniapp && npx tsc --noEmit`.
- The `telegram-web-app.js` script tag in `dist/index.html` is fine to strip for local checks; the app degrades outside Telegram.

## Guards (added after a mistake repeated)
- Before calling UI work done, render it in the browser at 390px and 1280px and check overflow, clipped text, overlap and contrast.
- Never report success while a current check fails; name the failing check in the final message.
