// Vite alias of the shared UI: merge it into the resolve of the app next to the admin one, e.g. in vite.config.ts
//   resolve: { ...adminCoreResolve(), alias: { ...adminCoreAlias, ...uiAlias } }
// `@lab/ui` is `ui/src`, so `@lab/ui/date-picker.css` is the stylesheet. React is taken from the app (the `dedupe` of adminCoreResolve covers it: one copy of React).
import { fileURLToPath } from 'node:url'

export const uiAlias = { '@lab/ui': fileURLToPath(new URL('./src', import.meta.url)) }
