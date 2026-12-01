// The public demo (crm.anvilcode.ru/demo): the cabinet on the in-page backend, signed in as the demo user, for a visitor of the landing. It is the build at /demo (VITE_DEMO=1),
// or, in development, a tab opened with `?demo=1` (remembered for that tab only, sessionStorage). The demo never touches a real session: its token and its data have their own keys.
// A file of its own because the in-page store (server/persist.ts) imports it under node too (the self-check), where `import.meta.env` and the browser storage do not exist.

export function isDemo(): boolean {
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
/** A key of the browser storage: the demo keeps its own (`crm.demo.token`), so it never signs a real user out. */
export const storageKey = (name: string) => (isDemo() ? `crm.demo.${name}` : `crm.${name}`)
