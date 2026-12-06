# FairAudit — React (exact port of the HTML prototype)

This is not a rewrite. The prototype's CSS and JavaScript are copied in
**verbatim** — nothing renamed, nothing restyled, no logic changed — and
started from inside a single React component. The result is pixel- and
behaviour-identical to `index.html`.

## Why this approach, not a component-by-component rebuild

Two earlier attempts (Flutter, then a componentized React version) drifted
from the prototype's exact look. To guarantee zero drift, the safest method
is to not re-express the UI at all: keep the original engine intact and let
React only own the mount point.

- `src/legacy.css` — the prototype's `<style>` block, copied line for line.
- `src/legacy-app.js` — the prototype's `<script>` block, copied line for
  line, wrapped in one `export function mountFairAudit() { ... }` so it can
  be started from React instead of running as a bare page script. Nothing
  inside the function was edited.
- `src/App.jsx` — renders the same three divs the script expects
  (`#root`, `#toasts`, `#modal`) and calls `mountFairAudit()` once on mount.
  React does not touch their contents afterwards; the legacy script owns
  them exactly as it did in the original file.

If you diff `legacy.css` against the `<style>` block of your `index.html`,
and `legacy-app.js` (minus the wrapper lines) against the `<script>` block,
they match.

## Run it

```cmd
cd react-app
npm install
npm run dev
```

## Build and deploy

```cmd
npm run build
cd dist
npx vercel --prod
```

## Verified

- Production build compiles with no errors.
- Loaded the built bundle in a headless DOM and ran it end to end: sign in
  as Admin, dashboard, history (8 rows), open an audit, report renders with
  its Download PDF button — zero runtime errors.

## Updating the design later

Edit `src/legacy.css` or `src/legacy-app.js` directly — they are the whole
application. There is nothing else to keep in sync.
