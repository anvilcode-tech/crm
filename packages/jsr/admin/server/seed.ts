// The defaults of the admin: the roles and permissions of `packages/auth` and the two demo system tasks. A host calls these from its seed.
import { builtinPermissions, defaultGrants } from './permissions.ts'
import type { AdminTables, TaskRow } from './types.ts'

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()

/**
 * Makes the default roles (`admin`, `moderator`, `user`) when the store has none, and, always, the permissions that are registered but missing (idempotent: a
 * service may register more later and call this again). A permission created now goes to the `admin` role and to the default roles that carry it
 * (`registerPermissions` grants); one the administrator took off a role later stays off.
 */
export function ensureDefaultRoles(t: AdminTables, nextId: (prefix: string) => string): void {
  const now = Date.now()
  if (!t.roles.length) for (const name of ['admin', 'moderator', 'user']) t.roles.push({ id: nextId('role'), name, permissionIds: [], created_at: iso(now - 90 * DAY) })
  const grants = defaultGrants()
  for (const name of builtinPermissions()) {
    if (t.permissions.some((p) => p.name === name)) continue
    const id = nextId('perm')
    t.permissions.push({ id, name, created_at: iso(now - 90 * DAY) })
    for (const r of t.roles) if (r.name === 'admin' || grants[r.name]?.includes(name)) r.permissionIds.push(id)
  }
}

/** A system task that recurs every hour and finished a while ago (the Tasks page has something to show before anybody runs anything). */
export function scheduledTask(nextId: (prefix: string) => string, v: { name: string; description: string; handler: string; payload: unknown; ranMinutesAgo: number; runs: number }): TaskRow {
  const now = Date.now()
  return {
    id: nextId('task'), name: v.name, description: v.description, handler: v.handler, payload: v.payload,
    steps: [{ name: 'Done', done: true }], progress: 1, status: 'completed', schedule: { type: 'interval', value: 3600 },
    next_run_at: iso(now + (60 - v.ranMinutesAgo) * 60_000), started_at: iso(now - v.ranMinutesAgo * 60_000 - 4_000), completed_at: iso(now - v.ranMinutesAgo * 60_000),
    error: null, runs: v.runs, updated_at: iso(now - v.ranMinutesAgo * 60_000), created_at: iso(now - 14 * DAY),
  }
}
