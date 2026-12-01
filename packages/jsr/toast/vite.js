// Vite settings for an app that uses the shared toasts: merge `toastAlias` into its resolve (the admin's `adminCoreAlias` already holds it: @lab/admin uses the swipe too).
// `@lab/toast` is `packages/jsr/toast/src`; React is taken from the app (the `dedupe` of adminCoreResolve covers it: one copy of React).
import { fileURLToPath } from 'node:url'

export const toastAlias = { '@lab/toast': fileURLToPath(new URL('./src', import.meta.url)) }
export const toastDedupe = ['react', 'react-dom']

export function toastResolve() {
  return { alias: toastAlias, dedupe: toastDedupe }
}
