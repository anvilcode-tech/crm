// Registers the fake backend with the debug panel agent (window.__labDebugHost).
// The one place where app code meets the panel; a real backend would expose the same shape over HTTP.
import { app } from '../server/app'
import { debugApi } from '../server/debug/api'
import { bus, type TraceEvent } from '../server/debug/bus'
import { ACCOUNTS } from '../server/db/people'
import { store } from '../server/db/store'
import { save } from '../server/persist'
import { spec } from '../spec/app.spec'
import { storageKey } from '../src/core/demo'

const TOKEN = storageKey('token')

declare global {
  interface Window {
    __labDebugHost?: unknown
  }
}

export function installDebugHost(): void {
  // every write goes to the snapshot, so a reload finds the data again
  bus.subscribe((e) => {
    if ((e.layer === 'server' && e.kind === 'route') || e.kind === 'panel') save()
  })
  const commands: Record<string, (args: any) => unknown> = {
    ...(debugApi as unknown as Record<string, (args: any) => unknown>),
    routes: () => app.routes.filter((r) => r.method !== 'ALL' && !r.path.includes('_debug')).map((r) => ({ method: r.method, path: r.path })),
    /** The list of the users panel: the accounts of the seed first, then everybody who signed up; a text filters by name or e-mail. */
    people: (a: { q?: string }) => {
      const q = (a?.q ?? '').toLowerCase().trim()
      const demo = (u: { email: string }) => ACCOUNTS.some((a) => a.email === u.email)
      return store.tables.users
        .filter((u) => u.active && (!q || [u.name, u.email].some((t) => t.toLowerCase().includes(q))))
        .slice(0, 60)
        .map((u) => ({ id: u.id, name: u.name, email: u.email, profession: u.email, demo: demo(u) }))
    },
    /** A session for a person without switching the browser to him (the e2e call the API as several people in one page). */
    newSession: (a: { userId: string }) => debugApi.loginAs(a),
    loginAs: (a: { userId: string }) => {
      const r = debugApi.loginAs(a)
      localStorage.setItem(TOKEN, r.token)
      return r
    },
    session: () => {
      const token = localStorage.getItem(TOKEN)
      const s = store.tables.sessions.find((x) => x.id === token)
      const u = s && store.tables.users.find((x) => x.id === s.userId)
      return { user: u ? { id: u.id, name: u.name, email: u.email } : null }
    },
    logout: () => {
      localStorage.removeItem(TOKEN)
      return { ok: true }
    },
    counts: () => Object.fromEntries(Object.entries(store.tables).map(([k, v]) => [k, v.length])),
  }
  window.__labDebugHost = {
    name: 'AnvilCode CRM',
    spec,
    subscribe: (fn: (e: TraceEvent) => void) => bus.subscribe(fn),
    async call(cmd: string, args: unknown) {
      const f = commands[cmd]
      if (!f) throw new Error(`unknown command: ${cmd}`)
      return f(args)
    },
  }
  window.dispatchEvent(new Event('lab-debug-host'))
}
