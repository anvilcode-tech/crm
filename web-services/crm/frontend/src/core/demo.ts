// The public demo (crm.anvilcode.ru/demo): the cabinet on the in-page backend, signed in as the demo user, for a visitor of the landing. It is the build at /demo (VITE_DEMO=1),
// or, in development, a tab opened with `?demo=1` (remembered for that tab only, sessionStorage). The demo never touches a real session: its token and its data have their own keys.
// A file of its own because the in-page store (server/persist.ts) imports it under node too (the self-check), where `import.meta.env` and the browser storage do not exist.

export function isDemo(): boolean {
  if (isStorybook()) return false // the Storybook is never the demo (its stories share one tab, a flag of the demo page would reach every other story)
  try {
    if (import.meta.env.VITE_DEMO === '1') return true
    if (new URLSearchParams(location.search).get('demo') === '1') sessionStorage.setItem('crm.demo', '1')
    return sessionStorage.getItem('crm.demo') === '1'
  } catch {
    return false
  }
}
/** Leaves the demo of a development tab (the next load is the real app again). */
export function leaveDemo(): void {
  try {
    sessionStorage.removeItem('crm.demo')
  } catch {
    /* ignore */
  }
}
/** The Storybook (.storybook/, VITE_STORYBOOK=1): its pages run on the in-page backend like the demo, but without the banner of the demo. */
export const isStorybook = (): boolean => {
  try {
    return import.meta.env.VITE_STORYBOOK === '1'
  } catch {
    return false
  }
}
/** A key of the browser storage: the demo (`crm.demo.token`) and the Storybook (`crm.storybook.token`) keep their own, so they never sign a real user out. */
export const storageKey = (name: string) => (isDemo() ? `crm.demo.${name}` : isStorybook() ? `crm.storybook.${name}` : `crm.${name}`)
