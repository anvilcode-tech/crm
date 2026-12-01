// The admin API of the prototype, mounted at /api/admin: the shared admin of `packages/jsr/admin/server` (login, me, logout, users, roles, permissions, sessions,
// system tasks: the routes of `packages/admin_api`) connected to the store of crm. Its own admin page ("Workspace data") reads `GET /api/crm/stats`; more routes of its own are
// added to `api.app` with `api.require('<module>.<model>.<action>', ...)` (see teamfind/server/admin.ts for the moderation queue).
import { createAdminApi } from '@lab/admin-server'
import type { Context } from 'hono'
import type { Env } from './app'
import { createMailer } from './mail'
import { save } from './persist'
import { sleep } from './debug/bus'
import { adminTables, nextId, type TableName, type UserRow } from './db/store'

type C = Context<Env>
const repoOf = (c: unknown) => (c as C).var.repo

export const api = createAdminApi<UserRow>({
  tables: adminTables, // the system tasks are the table `system_tasks` here (`tasks` is the CRM's)
  nextId,
  run: (c) => ((table: string, ...rest: unknown[]) => (repoOf(c).run as (t: TableName, ...a: unknown[]) => unknown)(table as TableName, ...rest)) as never,
  save,
  sleep,
  // an address that is not confirmed yet is an account that is not `active` (the sign-in refuses it)
  isConfirmed: (u) => u.active,
  createUser: (c, v) => repoOf(c).insertUser({ name: v.name, email: v.email, active: v.emailConfirmed, passwordHash: v.passwordHash }),
  deleteAccount: async (c, id) => void (await repoOf(c).deleteAccount(id)),
  afterPatch: (u, set) => {
    if (set.emailConfirmed !== undefined) u.active = set.emailConfirmed
  },
})

// `email.send`: the mailer of this app (the demo digest task uses it)
api.engine.registerHandler('email.send', {
  category: 'Mail',
  description: 'Send an e-mail (payload: to, subject, body)',
  async run(c) {
    const { to, subject, body } = c.payload as { to?: unknown; subject?: unknown; body?: unknown }
    if (typeof to !== 'string' || !to.includes('@') || typeof subject !== 'string' || typeof body !== 'string') throw new Error('the payload needs `to` (an address), `subject` and `body`')
    c.total(2)
    await c.step('Preparing the letter', 300)
    await createMailer({ reqId: `task-${c.taskId}` }).send({ to: to.toLowerCase(), subject, text: body, html: `<p>${body}</p>`, template: 'task', userId: null })
    await c.step(`Sent to ${to}`, 200)
  },
})

export const admin = api.app
