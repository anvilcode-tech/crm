// The debug facade: everything the panel (and Playwright, over /api/_debug) can ask of the fake backend.
// Reads and writes the store directly, like a database console, not through the app routes.
import { dbConfig } from '../db/repo'
import { seed } from '../db/seed'
import { ensureDefaultRoles } from '@lab/admin-server'
import { adminTables, clear, newSession, nextId, store, TABLES, type TableName } from '../db/store'
import { mailConfig, type MailMode } from '../mail'
import { bus } from './bus'
import { condsToSql, matches, parseSql, type Cond } from './sql'
import { addRule, rules, type Rule } from './rules'

type Row = Record<string, unknown>
const table = (name: string): Row[] => {
  if (!TABLES.includes(name as TableName)) throw new Error(`no such table: ${name}`)
  return store.tables[name as TableName] as unknown as Row[]
}

export interface RowsQuery {
  table: string
  q?: string
  sort?: string
  dir?: 'asc' | 'desc'
  page?: number
  size?: number
  where?: Record<string, unknown>
  conds?: Cond[]
  limit?: number
}

/** foreign keys of the prototype: table -> field -> the table it points to */
export const RELATIONS: Record<string, Record<string, { table: string; nullable?: boolean }>> = {
  workspaces: { organization_id: { table: 'organizations' } },
  workspace_members: { workspace_id: { table: 'workspaces' }, user_id: { table: 'users' } },
  workspace_invites: { workspace_id: { table: 'workspaces' } },
  customer_contacts: { customer_id: { table: 'customers' } },
  orders: { customer_id: { table: 'customers', nullable: true }, seller_id: { table: 'sellers', nullable: true } },
  finance_entries: { order_id: { table: 'orders', nullable: true } },
  time_entries: { task_id: { table: 'tasks' } },
  reminders: { task_id: { table: 'tasks' } },
  documents: { quote_id: { table: 'quotes', nullable: true } },
  notifications: { comment_id: { table: 'comments' } },
  sessions: { userId: { table: 'users' } },
  tokens: { userId: { table: 'users' } },
}
const label = (r: Row) => String(r.name ?? r.title ?? r.profession ?? r.email ?? r.id)

function checkCols(name: string, conds: Cond[]) {
  const cols = columnsOf(table(name))
  for (const c of conds) if (cols.length && !cols.includes(c.col)) throw new Error(`no column "${c.col}" in ${name} (${cols.join(', ')})`)
}

export const debugApi = {
  tables() {
    return TABLES.map((name) => ({ name, count: table(name).length, columns: columnsOf(table(name)) }))
  },

  rows(p: RowsQuery) {
    const size = p.size ?? 50
    const page = p.page ?? 1
    let rows = table(p.table)
    if (p.where) rows = rows.filter((r) => Object.entries(p.where!).every(([k, v]) => r[k] === v))
    if (p.conds?.length) {
      checkCols(p.table, p.conds)
      rows = rows.filter((r) => p.conds!.every((c) => matches(r, c)))
    }
    if (p.q) {
      const q = p.q.toLowerCase()
      rows = rows.filter((r) => Object.values(r).some((v) => String(v).toLowerCase().includes(q)))
    }
    if (p.sort) {
      const sign = p.dir === 'desc' ? -1 : 1
      const key = p.sort
      rows = [...rows].sort((a, b) => {
        const av = a[key] as string | number | boolean
        const bv = b[key] as string | number | boolean
        return (av < bv ? -1 : av > bv ? 1 : 0) * sign
      })
    }
    if (p.limit) rows = rows.slice(0, p.limit)
    return { total: rows.length, rows: rows.slice((page - 1) * size, page * size) }
  },

  /** parse the pseudo SQL of the store console; a select is a plan the panel runs through `rows` */
  parseSql: (p: { text: string; table: string }) => parseSql(p.text, p.table),

  /** DELETE ... WHERE ...; with dryRun it only counts */
  deleteWhere(p: { table: string; conds: Cond[]; dryRun?: boolean }) {
    checkCols(p.table, p.conds)
    const rows = table(p.table)
    const hit = rows.filter((r) => p.conds.every((c) => matches(r, c)))
    if (p.dryRun) return { count: hit.length }
    const ids = new Set(hit.map((r) => r.id))
    store.tables[p.table as TableName] = rows.filter((r) => !ids.has(r.id)) as never
    bus.emit({ layer: 'db', kind: 'panel', name: `DELETE ${p.table} (panel)`, node: `db.${p.table}`, status: 'ok', data: { query: `DELETE FROM ${p.table}${p.conds.length ? ' WHERE ' + condsToSql(p.conds) : ''}`, rowCount: hit.length, by: 'debug panel' } })
    return { count: hit.length }
  },

  removeMany(p: { table: string; ids: string[] }) {
    const ids = new Set(p.ids)
    const before = table(p.table).length
    store.tables[p.table as TableName] = table(p.table).filter((r) => !ids.has(r.id as string)) as never
    const count = before - table(p.table).length
    bus.emit({ layer: 'db', kind: 'panel', name: `DELETE ${p.table} (panel)`, node: `db.${p.table}`, status: 'ok', data: { query: `DELETE FROM ${p.table} WHERE id IN (${p.ids.map((i) => `'${i}'`).join(', ')})`, rowCount: count, by: 'debug panel' } })
    return { count }
  },

  relations: () => RELATIONS,

  /** rows for a searchable select: by id, or by a text in the name/title/email/id */
  lookup(p: { table: string; q?: string; id?: string; limit?: number }) {
    const rows = table(p.table)
    if (p.id) {
      const r = rows.find((x) => x.id === p.id)
      return r ? [{ id: r.id as string, label: label(r) }] : []
    }
    const q = (p.q ?? '').toLowerCase()
    return rows
      .filter((r) => !q || [r.id, r.name, r.title, r.email].some((v) => String(v ?? '').toLowerCase().includes(q)))
      .slice(0, p.limit ?? 8)
      .map((r) => ({ id: r.id as string, label: label(r) }))
  },

  /** who points at this row: [{ table, field, count }] for the "referenced by" links */
  refs(p: { table: string; id: string }) {
    const out: { table: string; field: string; count: number }[] = []
    for (const [t, fields] of Object.entries(RELATIONS))
      for (const [f, rel] of Object.entries(fields))
        if (rel.table === p.table) {
          const count = table(t).filter((r) => r[f] === p.id).length
          if (count) out.push({ table: t, field: f, count })
        }
    return out
  },

  /** Edit a field of a row, like UPDATE in a database console. */
  patch(p: { table: string; id: string; field: string; value: unknown }) {
    const row = table(p.table).find((r) => r.id === p.id)
    if (!row) throw new Error(`no row ${p.id} in ${p.table}`)
    const before = row[p.field]
    row[p.field] = p.value
    bus.emit({
      layer: 'db',
      kind: 'panel',
      name: `UPDATE ${p.table} (panel)`,
      node: `db.${p.table}`,
      status: 'ok',
      data: { query: `UPDATE ${p.table} SET ${p.field} = ${JSON.stringify(p.value)} WHERE id = '${p.id}'`, before, after: p.value, by: 'debug panel' },
    })
    return row
  },

  remove(p: { table: string; id: string }) {
    const rows = table(p.table)
    const i = rows.findIndex((r) => r.id === p.id)
    if (i < 0) throw new Error(`no row ${p.id} in ${p.table}`)
    rows.splice(i, 1)
    bus.emit({ layer: 'db', kind: 'panel', name: `DELETE ${p.table} (panel)`, node: `db.${p.table}`, status: 'ok', data: { query: `DELETE FROM ${p.table} WHERE id = '${p.id}'`, by: 'debug panel' } })
    return { ok: true }
  },

  insert(p: { table: string; row: Row }) {
    const row = { id: nextId(p.table.slice(0, 1)), createdAt: Date.now(), ...p.row }
    table(p.table).push(row)
    bus.emit({ layer: 'db', kind: 'panel', name: `INSERT ${p.table} (panel)`, node: `db.${p.table}`, status: 'ok', data: { query: `INSERT INTO ${p.table} VALUES ${JSON.stringify(row)}`, by: 'debug panel' } })
    return row
  },

  /** A ready account (the e-mail is confirmed), for a test set-up: the e2e do not sign up through the form to get a second account. */
  /** `roles` (names, e.g. `['admin', 'user']`) makes the default roles of the admin when the store has none, and gives them to the account. */
  createMember(p: { name: string; email: string; password: string; roles?: string[] }) {
    if (p.roles) ensureDefaultRoles(adminTables(), nextId)
    const id = nextId('u')
    const row = { id, name: p.name, email: p.email.toLowerCase(), active: true, createdAt: Date.now(), passwordHash: `h:${p.password}`, roleNames: p.roles ?? ['user'], locale: null }
    store.tables.users.push(row)
    bus.emit({ layer: 'db', kind: 'panel', name: 'INSERT users (panel)', node: 'db.users', status: 'ok', data: { query: `INSERT INTO users (name, email, active) VALUES ('${p.name}', '${row.email}', true)`, by: 'debug panel' } })
    return { id, email: row.email }
  },

  mails(p: { to?: string; userId?: string } = {}) {
    return store.mails.filter((m) => (!p.to || m.to === p.to) && (!p.userId || m.userId === p.userId)).slice().reverse()
  },
  clearMails() {
    store.mails.length = 0
    return { ok: true }
  },
  setMailMode(p: { mode: MailMode }) {
    mailConfig.mode = p.mode
    return { mode: mailConfig.mode }
  },
  mailMode: () => ({ mode: mailConfig.mode }),

  rules: () => rules,
  addRule: (p: Partial<Rule>) => addRule(p),
  patchRule(p: { id: string; patch: Partial<Rule> }) {
    const r = rules.find((x) => x.id === p.id)
    if (!r) throw new Error('no such rule')
    Object.assign(r, p.patch)
    return r
  },
  removeRule(p: { id: string }) {
    const i = rules.findIndex((x) => x.id === p.id)
    if (i >= 0) rules.splice(i, 1)
    return { ok: true }
  },

  setDbDelay: (p: { ms: number }) => ((dbConfig.delayMs = p.ms), { ms: dbConfig.delayMs }),
  dbDelay: () => ({ ms: dbConfig.delayMs }),

  /** The session switcher: make a session for any user and hand back the token ("log in as Marie"). */
  loginAs(p: { userId: string }) {
    const user = store.tables.users.find((u) => u.id === p.userId)
    if (!user) throw new Error('no such user')
    const session = newSession(user.id, 'Debug panel')
    store.tables.sessions.push(session)
    bus.emit({ layer: 'server', kind: 'step', name: `debug: log in as ${user.name}`, status: 'ok', data: { userId: user.id } })
    return { token: session.id, user: { id: user.id, name: user.name, email: user.email } }
  },

  reset(_p: object = {}) {
    seed()
    bus.emit({ layer: 'server', kind: 'step', name: 'debug: reset and re-seed', status: 'ok' })
    return { ok: true }
  },
  wipe() {
    clear()
    return { ok: true }
  },
}

function columnsOf(rows: Row[]): string[] {
  const seen = new Set<string>()
  for (const r of rows.slice(0, 50)) for (const k of Object.keys(r)) seen.add(k)
  return [...seen]
}

export type DebugApi = typeof debugApi
