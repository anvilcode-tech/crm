# @lab/toast: the toasts of every service (a JSR package)

One toast store and host for all React frontends (realplan, teamfind, stockone, mobile-parts, crm, anvilcode) and the swipe of the shared admin (`@lab/admin`).
A toast hides by itself after its time; **swiped to the left it goes away**: it follows the finger (or the mouse), past 40% of its width (64 to 120 px) or with a
fast flick it slides out and is removed, a short drag springs back. The auto-hide timer waits while the toast is dragged. A vertical move still scrolls the page
(`touch-action: pan-y`), and a click right after a drag is swallowed (a crm toast closes on click).

```
jsr.json, package.json   the package: name, exports (".", "./swipe", "./vite")
src/index.tsx            createToasts({ tr, variant, prefix, ms }) -> { toast, toastOk, toastFail, clearToasts, Toasts, show, dismiss, store }
src/store.ts             createToastStore: the list, the timers (pause / resume), useSyncExternalStore-ready
src/swipe.ts             useSwipeDismiss({ onDismiss, onStart, onCancel }): spread it on any toast element (the admin's toaster uses it)
vite.js                  toastAlias / toastResolve (adminCoreAlias of @lab/admin already contains it)
```

## Use it in an app

1. **Vite and TypeScript.** An app that uses `adminCoreResolve()` / `adminCoreAlias` gets `@lab/toast` with it; another one merges `toastAlias` from
   `packages/jsr/toast/vite.js`. `tsconfig.json`: `"@lab/toast"` -> `packages/jsr/toast/src/index.tsx` and `"@lab/toast/*"` -> `packages/jsr/toast/src/*` in `paths`,
   `packages/jsr/toast` in `include`. The frontend `Dockerfile` copies `packages/jsr/toast` and its `Dockerfile.dockerignore` lets it in;
   `.harness/ci/common.sh` hashes it into the frontend image tag.
2. **The binding** (`src/components/ui/toast.tsx`, so the call sites import from the app as before):
   `export const { toast, toastOk, toastFail, clearToasts, Toasts } = createToasts({ tr })`, and `<Toasts />` once in the root route.
3. **The look stays the service's**: `variant` picks the markup its stylesheet is written for.
   - `card` (default): `.toaster` > `.toast.toast--<kind>` > `.toast__content` (`.toast__title`, `.toast__description`) + `.toast__close`
   - `icon`: `section.toasts` > `.toast.<kind>` > `.toast-icon`, `.toast-body` (`.toast-title`, `.toast-desc`) + `.toast-x` (teamfind)
   - `plain`: `.<prefix>-toasts` > `.<prefix>-toast` with `strong` + `span`, closed by a click (crm, `prefix: 'crm'`)

   The swipe moves the toast with the CSS `translate` property (it adds to the stylesheet's `transform` and enter animation) and sets `data-swiping` while dragged
   and `data-swipe-direction="left"` while it slides out.
4. **Test ids** are what the services had: `toast` (with `data-kind`) on every toast, `toasts` on the plain host, `toast-title` / `toast-description` in the icon markup.

The title is an English text shown through the app's `tr`; the description is shown as it is (`toastFail` translates the server's English error).
