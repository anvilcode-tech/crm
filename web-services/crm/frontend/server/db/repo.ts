// The repository: the only way the routes touch the data. Every call emits a `db` trace event
// with the query as SQL-like text, its input and its output, like a database console.
// Today the adapter is memory; a real adapter (Postgres) implements the same methods.
import { bus, sleep, type Ctx } from '../debug/bus'
import { canManage as coreCanManage, newAdminSession } from '@lab/admin-server'
import { adminTables, CRM_TABLES as CRM_TABLE_NAMES, nextId, store, type CrmTable, type TableName, type Tables, type TenantTable, type TokenRow, type UserRow } from './store'

export const dbConfig = { delayMs: 3 }

const lit = (v: unknown) => (typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : JSON.stringify(v))
const preview = (rows: unknown[], n = 5) => rows.slice(0, n)
const sets = (set: object) => Object.entries(set).map(([k, v]) => `${k} = ${lit(v ?? null)}`).join(', ')
export const nowIso = () => new Date().toISOString()

/** Does this person pass the admin gate: the `admin` role (a superuser) or any permission (each page and route then needs its own)? */
export function canManage(u: Pick<UserRow, 'roleNames'>): boolean {
  return coreCanManage(adminTables(), u)
}

/** The name teammates @mention: the part of the e-mail before the @, lower case, `[a-z0-9._-]` only. */
export function handleOf(u: Pick<UserRow, 'email'>): string {
  return (u.email.split('@')[0] ?? '').toLowerCase().replace(/[^a-z0-9._-]/g, '')
}

type RowOf<K extends CrmTable> = Tables[K][number]
/** A CRM row as the routes see it: without the `workspace_id` (the answers of the backend do not show it). */
export type Out<K extends CrmTable> = Omit<RowOf<K>, 'workspace_id'>
type In<K extends CrmTable> = Omit<RowOf<K>, 'id' | 'workspace_id'>
type TenantRow<K extends TenantTable> = Tables[K][number]

/** The row without its `workspace_id`. */
function bare<R extends { workspace_id?: string }>(row: R): Omit<R, 'workspace_id'> {
  const { workspace_id: _, ...rest } = row
  return rest
}

/**
 * The repository of a request. `pid` is the workspace of the request (the `Scope` of the backend): the generic CRM calls then see only the rows of that workspace, new rows
 * get it, and the rows come back without the field. Without a workspace (the routes outside a workspace) the generic calls see every row.
 */
export function createRepo(ctx: Ctx, pid: string | null = null) {
  async function run<T>(table: TableName, op: string, query: string, input: unknown, fn: () => T, rows?: (r: T) => unknown[]): Promise<T> {
    const t0 = performance.now()
    await sleep(dbConfig.delayMs)
    let out: T
    try {
      out = fn()
    } catch (e) {
      bus.emit({ layer: 'db', kind: 'query', name: `${op} ${table}`, node: `db.${table}`, status: 'error', ...ctx, dur: Math.round(performance.now() - t0), data: { query, input, error: String(e) } })
      throw e
    }
    const found = rows ? rows(out) : out == null ? [] : [out]
    bus.emit({ layer: 'db', kind: 'query', name: `${op} ${table}`, node: `db.${table}`, status: 'ok', ...ctx, dur: Math.round(performance.now() - t0), data: { query, input, rowCount: found.length, output: preview(found) } })
    return out
  }
  const t = () => store.tables // a reset or a restore replaces the arrays, so read them at call time
  const rowsOf = <R>(r: R[]) => r
  const inScope = (r: { workspace_id?: string }) => pid === null || r.workspace_id === pid
  const scoped = <K extends CrmTable>(table: K) => (t()[table] as { id: string; workspace_id: string }[]).filter(inScope) as unknown as RowOf<K>[]
  const andWorkspace = pid === null ? '' : ` AND workspace_id = ${lit(pid)}`
  const whereWorkspace = pid === null ? '' : ` WHERE workspace_id = ${lit(pid)}`

  return {
    /** The trace runner itself (the shared admin makes its own queries through it). */
    run,
    // --- users ---------------------------------------------------------------------------------
    findUserByEmail: (email: string) =>
      run('users', 'SELECT', `SELECT * FROM users WHERE email = ${lit(email)} LIMIT 1`, { email }, () => t().users.find((u) => u.email === email) ?? null),
    getUser: (id: string) => run('users', 'SELECT', `SELECT * FROM users WHERE id = ${lit(id)}`, { id }, () => t().users.find((u) => u.id === id) ?? null),
    insertUser: (u: Pick<UserRow, 'name' | 'email' | 'active' | 'passwordHash'>) =>
      run('users', 'INSERT', `INSERT INTO users (name, email, active, passwordHash) VALUES (${lit(u.name)}, ${lit(u.email)}, ${u.active}, '***')`, { ...u, passwordHash: '***' }, () => {
        const row: UserRow = { ...u, id: nextId('u'), createdAt: Date.now(), roleNames: ['user'], locale: null }
        t().users.push(row)
        return row
      }),
    activateUser: (id: string) =>
      run('users', 'UPDATE', `UPDATE users SET active = true WHERE id = ${lit(id)}`, { id }, () => {
        const row = t().users.find((u) => u.id === id)
        if (row) row.active = true
        return row ?? null
      }),
    setPassword: (id: string, passwordHash: string) =>
      run('users', 'UPDATE', `UPDATE users SET passwordHash = '***' WHERE id = ${lit(id)}`, { id, passwordHash: '***' }, () => {
        const row = t().users.find((u) => u.id === id)
        if (row) row.passwordHash = passwordHash
        return row ?? null
      }),
    /** The interface language of the account (`null` = detect automatically). */
    setLocale: (id: string, locale: UserRow['locale']) =>
      run('users', 'UPDATE', `UPDATE users SET locale = ${lit(locale)} WHERE id = ${lit(id)}`, { id, locale }, () => {
        const row = t().users.find((u) => u.id === id)
        if (row) row.locale = locale
        return row ?? null
      }),
    /** The account with its sessions, tokens and memberships; the organizations it owned and the invitations it sent stay without it (the CRM data stays in its workspaces). */
    deleteAccount: (id: string) =>
      run('users', 'DELETE', `DELETE sessions, tokens, workspace_members WHERE user_id = ${lit(id)}; UPDATE organizations SET owner_id = NULL WHERE owner_id = ${lit(id)}; DELETE users WHERE id = ${lit(id)}`, { id }, () => {
        const tb = store.tables
        tb.sessions = tb.sessions.filter((x) => x.userId !== id)
        tb.tokens = tb.tokens.filter((x) => x.userId !== id)
        tb.workspace_members = tb.workspace_members.filter((x) => x.user_id !== id)
        for (const o of tb.organizations) if (o.owner_id === id) o.owner_id = null
        for (const i of tb.workspace_invites) if (i.invited_by === id) i.invited_by = null
        tb.users = tb.users.filter((x) => x.id !== id)
        return true
      }),

    // --- sessions and tokens -------------------------------------------------------------------
    insertSession: (userId: string, device = 'Unknown', ip = '') =>
      run('sessions', 'INSERT', `INSERT INTO sessions (id, userId, device, ip) VALUES ('<new token>', ${lit(userId)}, ${lit(device)}, ${lit(ip)})`, { userId, device, ip }, () => {
        const row = newAdminSession(nextId, userId, device, ip)
        t().sessions.push(row)
        return row
      }),
    getSession: (id: string) => run('sessions', 'SELECT', `SELECT * FROM sessions WHERE id = ${lit(id)}`, { id }, () => t().sessions.find((s) => s.id === id) ?? null),
    deleteSession: (id: string) =>
      run('sessions', 'DELETE', `DELETE FROM sessions WHERE id = ${lit(id)}`, { id }, () => {
        store.tables.sessions = t().sessions.filter((s) => s.id !== id)
        return null
      }),
    deleteSessionsOfUser: (userId: string) =>
      run('sessions', 'DELETE', `DELETE FROM sessions WHERE userId = ${lit(userId)}`, { userId }, () => {
        store.tables.sessions = t().sessions.filter((x) => x.userId !== userId)
        return null
      }),
    insertToken: (userId: string, kind: TokenRow['kind'], ttlMs: number) =>
      run('tokens', 'INSERT', `INSERT INTO tokens (id, userId, kind, expiresAt) VALUES ('<new token>', ${lit(userId)}, ${lit(kind)}, time::now() + ${Math.round(ttlMs / 60000)}m)`, { userId, kind, ttlMs }, () => {
        const row: TokenRow = { id: `${kind[0]}_${Math.random().toString(16).slice(2, 14)}${Date.now().toString(16)}`, userId, kind, used: false, createdAt: Date.now(), expiresAt: Date.now() + ttlMs }
        t().tokens.push(row)
        return row
      }),
    getToken: (id: string) => run('tokens', 'SELECT', `SELECT * FROM tokens WHERE id = ${lit(id)}`, { id }, () => t().tokens.find((x) => x.id === id) ?? null),
    useToken: (id: string) =>
      run('tokens', 'UPDATE', `UPDATE tokens SET used = true WHERE id = ${lit(id)}`, { id }, () => {
        const row = t().tokens.find((x) => x.id === id)
        if (row) row.used = true
        return row ?? null
      }),

    // --- the CRM collections: one generic set of calls, inside the workspace of the request (the rules are in server/crm/) ---------------
    /** The workspace of the request (null outside one). */
    pid,
    /** All rows of a collection, in insertion order. */
    all: <K extends CrmTable>(table: K) => run(table, 'SELECT', `SELECT * FROM ${table}${whereWorkspace}`, {}, () => scoped(table).map((r) => bare(r)) as Out<K>[], rowsOf),
    /** One row by id, or null. */
    get: <K extends CrmTable>(table: K, id: string) =>
      run(table, 'SELECT', `SELECT * FROM ${table} WHERE id = ${lit(id)}${andWorkspace}`, { id }, () => {
        const row = scoped(table).find((r) => (r as { id: string }).id === id)
        return (row ? bare(row) : null) as Out<K> | null
      }),
    /** Rows of a collection that satisfy a field test (`field = value`). */
    where: <K extends CrmTable>(table: K, field: string, value: unknown) =>
      run(table, 'SELECT', `SELECT * FROM ${table} WHERE ${field} = ${lit(value)}${andWorkspace}`, { field, value }, () => scoped(table).filter((r) => (r as Record<string, unknown>)[field] === value).map((r) => bare(r)) as Out<K>[], rowsOf),
    /** Makes a row in the workspace: the id comes from the store (`prefix_N`), the caller gives the other fields. */
    insert: <K extends CrmTable>(table: K, prefix: string, row: In<K>) =>
      run(table, 'INSERT', `CREATE ${table} CONTENT ${JSON.stringify({ ...row, workspace_id: pid })}`, row, () => {
        const full = { ...row, id: nextId(prefix), workspace_id: pid ?? '' } as unknown as RowOf<K>
        ;(t()[table] as unknown[]).push(full)
        return bare(full) as Out<K>
      }),
    /** Changes the fields in `set` of a row; null when there is none. */
    update: <K extends CrmTable>(table: K, id: string, set: Partial<In<K>>) =>
      run(table, 'UPDATE', `UPDATE ${table} SET ${sets(set)} WHERE id = ${lit(id)}${andWorkspace}`, { id, ...set }, () => {
        const row = scoped(table).find((r) => (r as { id: string }).id === id)
        if (!row) return null
        Object.assign(row, set)
        return bare(row) as Out<K>
      }),
    /** Deletes a row; false when there was none. */
    remove: <K extends CrmTable>(table: K, id: string) =>
      run(table, 'DELETE', `DELETE ${table} WHERE id = ${lit(id)}${andWorkspace} RETURN BEFORE`, { id }, () => {
        const before = t()[table].length
        ;(store.tables[table] as { id: string; workspace_id: string }[]) = (t()[table] as { id: string; workspace_id: string }[]).filter((r) => !(r.id === id && inScope(r)))
        return t()[table].length < before
      }),
    /** Deletes the rows whose `field` equals `value`; how many went. */
    removeWhere: <K extends CrmTable>(table: K, field: string, value: unknown) =>
      run(table, 'DELETE', `DELETE ${table} WHERE ${field} = ${lit(value)}${andWorkspace} RETURN BEFORE`, { field, value }, () => {
        const before = t()[table].length
        ;(store.tables[table] as unknown as Record<string, unknown>[]) = (t()[table] as unknown as Record<string, unknown>[]).filter((r) => !(r[field] === value && inScope(r)))
        return before - t()[table].length
      }),
    /** Sets `field` to null on the rows that point at `value` (a foreign key ON DELETE SET NULL); how many changed. */
    unlink: <K extends CrmTable>(table: K, field: string, value: unknown) =>
      run(table, 'UPDATE', `UPDATE ${table} SET ${field} = NULL WHERE ${field} = ${lit(value)}${andWorkspace}`, { field, value }, () => {
        let n = 0
        for (const r of scoped(table) as unknown as Record<string, unknown>[]) if (r[field] === value) (r[field] = null), n++
        return n
      }),
    count: (table: CrmTable) => run(table, 'SELECT', `SELECT count() FROM ${table}${whereWorkspace} GROUP ALL`, {}, () => scoped(table).length),

    // --- the tenants: organizations, workspaces, members, invitations (no workspace filter: the rules are in server/crm/workspaces.ts) --------------
    /** The rows of a tenant table that pass `test` (`what` is the condition for the trace). */
    tenants: <K extends TenantTable>(table: K, what: string, test: (r: TenantRow<K>) => boolean = () => true) =>
      run(table, 'SELECT', `SELECT * FROM ${table}${what ? ` WHERE ${what}` : ''}`, {}, () => (t()[table] as TenantRow<K>[]).filter(test), rowsOf),
    tenantInsert: <K extends TenantTable>(table: K, prefix: string, row: Omit<TenantRow<K>, 'id'>) =>
      run(table, 'INSERT', `CREATE ${table} CONTENT ${JSON.stringify(row)}`, row, () => {
        const full = { ...row, id: nextId(prefix) } as TenantRow<K>
        ;(t()[table] as TenantRow<K>[]).push(full)
        return full
      }),
    tenantUpdate: <K extends TenantTable>(table: K, id: string, set: Partial<Omit<TenantRow<K>, 'id'>>) =>
      run(table, 'UPDATE', `UPDATE ${table} SET ${sets(set)} WHERE id = ${lit(id)}`, { id, ...set }, () => {
        const row = (t()[table] as TenantRow<K>[]).find((r) => r.id === id)
        if (row) Object.assign(row, set)
        return row ?? null
      }),
    tenantRemove: <K extends TenantTable>(table: K, id: string) =>
      run(table, 'DELETE', `DELETE ${table} WHERE id = ${lit(id)}`, { id }, () => {
        const before = t()[table].length
        ;(store.tables[table] as TenantRow<K>[]) = (t()[table] as TenantRow<K>[]).filter((r) => r.id !== id)
        return t()[table].length < before
      }),
    /** A workspace and everything in it: its members, invitations and every CRM row (ON DELETE CASCADE). */
    deleteWorkspace: (id: string) =>
      run('workspaces', 'DELETE', `DELETE workspaces WHERE id = ${lit(id)} (cascade: workspace_members, workspace_invites, departments, positions, every CRM table)`, { id }, () => {
        const tb = store.tables
        tb.workspaces = tb.workspaces.filter((p) => p.id !== id)
        tb.workspace_members = tb.workspace_members.filter((m) => m.workspace_id !== id)
        tb.workspace_invites = tb.workspace_invites.filter((i) => i.workspace_id !== id)
        tb.departments = tb.departments.filter((d) => d.workspace_id !== id)
        tb.positions = tb.positions.filter((p) => p.workspace_id !== id)
        for (const name of CRM_TABLE_NAMES) (tb[name] as { workspace_id: string }[]) = (tb[name] as { workspace_id: string }[]).filter((r) => r.workspace_id !== id)
        return true
      }),
    /** Every row of a CRM table in a workspace, without the filter of the request (the support view of the admin). */
    countIn: (table: CrmTable, workspaceId: string) =>
      run(table, 'SELECT', `SELECT count() FROM ${table} WHERE workspace_id = ${lit(workspaceId)} GROUP ALL`, {}, () => (t()[table] as { workspace_id: string }[]).filter((r) => r.workspace_id === workspaceId).length),
  }
}

export type Repo = ReturnType<typeof createRepo>
