// Vite settings for an app that uses the shared admin: `resolve: adminCoreResolve()` in its vite.config.ts.
//  - `@lab/admin` is `packages/jsr/admin/src` (the frontend), `@lab/admin-server` is `packages/jsr/admin/server` (the in-browser backend);
//  - the packages the shared code imports (react, tanstack, zod, hono...) are taken from the app's own node_modules, so there is one copy of each
//    (two Reacts would break hooks): `dedupe` makes a file outside the app's folder resolve them from the app;
//  - `@lab/toast` (packages/jsr/toast) is in the alias too: the admin's toaster uses its swipe, and the apps take their toasts from it.
import { fileURLToPath } from 'node:url'
import { castAlias } from '../cast/vite.js'
import { toastAlias } from '../toast/vite.js'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))

export const adminCoreAlias = { ...toastAlias, ...castAlias, '@lab/admin-server': here('./server'), '@lab/admin': here('./src') }
export const adminCoreDedupe = ['react', 'react-dom', '@tanstack/react-query', '@tanstack/react-router', 'zod', 'hono']

export function adminCoreResolve() {
  return { alias: adminCoreAlias, dedupe: adminCoreDedupe }
}
