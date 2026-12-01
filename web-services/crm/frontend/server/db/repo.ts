// The repository: the only way the routes touch the data. Every call emits a `db` trace event
// with the query as SQL-like text, its input and its output, like a database console.
// Today the adapter is memory; a real adapter (Postgres) implements the same methods.
import { bus, sleep, type Ctx } from '../debug/bus'
import { canManage as coreCanManage, newAdminSession } from '@lab/admin-server'
import { adminTables, nextId, store, type CrmTable, type TableName, type Tables, type TokenRow, type UserRow } from './store'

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

export function createRepo(ctx: Ctx) {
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
    /** The account and its sessions and tokens (the CRM data is shared, it stays). */
    deleteAccount: (id: string) =>
      run('users', 'DELETE', `DELETE sessions, tokens WHERE user_id = ${lit(id)}; DELETE users WHERE id = ${lit(id)}`, { id }, () => {
        const tb = store.tables
        tb.sessions = tb.sessions.filter((x) => x.userId !== id)
        tb.tokens = tb.tokens.filter((x) => x.userId !== id)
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

    // --- the CRM collections: one generic set of calls (the rules are in server/crm/) -------------
    /** All rows of a collection, in insertion order. */
    all: <K extends CrmTable>(table: K) => run(table, 'SELECT', `SELECT * FROM ${table}`, {}, () => t()[table].slice() as RowOf<K>[], rowsOf),
    /** One row by id, or null. */
    get: <K extends CrmTable>(table: K, id: string) => run(table, 'SELECT', `SELECT * FROM ${table} WHERE id = ${lit(id)}`, { id }, () => ((t()[table] as { id: string }[]).find((r) => r.id === id) ?? null) as RowOf<K> | null),
    /** Rows of a collection that satisfy a field test (`field = value`). */
    where: <K extends CrmTable>(table: K, field: string, value: unknown) =>
      run(table, 'SELECT', `SELECT * FROM ${table} WHERE ${field} = ${lit(value)}`, { field, value }, () => (t()[table] as unknown as Record<string, unknown>[]).filter((r) => r[field] === value) as unknown as RowOf<K>[], rowsOf),
    /** Makes a row: the id comes from the store (`prefix_N`), the caller gives the other fields. */
    insert: <K extends CrmTable>(table: K, prefix: string, row: Omit<RowOf<K>, 'id'>) =>
      run(table, 'INSERT', `CREATE ${table} CONTENT ${JSON.stringify(row)}`, row, () => {
        const full = { ...row, id: nextId(prefix) } as RowOf<K>
        ;(t()[table] as unknown[]).push(full)
        return full
      }),
    /** Changes the fields in `set` of a row; null when there is none. */
    update: <K extends CrmTable>(table: K, id: string, set: Partial<Omit<RowOf<K>, 'id'>>) =>
      run(table, 'UPDATE', `UPDATE ${table} SET ${sets(set)} WHERE id = ${lit(id)}`, { id, ...set }, () => {
        const row = (t()[table] as { id: string }[]).find((r) => r.id === id)
        if (!row) return null
        Object.assign(row, set)
        return row as unknown as RowOf<K>
      }),
    /** Deletes a row; false when there was none. */
    remove: <K extends CrmTable>(table: K, id: string) =>
      run(table, 'DELETE', `DELETE ${table} WHERE id = ${lit(id)} RETURN BEFORE`, { id }, () => {
        const before = t()[table].length
        ;(store.tables[table] as { id: string }[]) = (t()[table] as { id: string }[]).filter((r) => r.id !== id)
        return t()[table].length < before
      }),
    /** Deletes the rows whose `field` equals `value`; how many went. */
    removeWhere: <K extends CrmTable>(table: K, field: string, value: unknown) =>
      run(table, 'DELETE', `DELETE ${table} WHERE ${field} = ${lit(value)} RETURN BEFORE`, { field, value }, () => {
        const before = t()[table].length
        ;(store.tables[table] as unknown as Record<string, unknown>[]) = (t()[table] as unknown as Record<string, unknown>[]).filter((r) => r[field] !== value)
        return before - t()[table].length
      }),
    count: (table: CrmTable) => run(table, 'SELECT', `SELECT count() FROM ${table} GROUP ALL`, {}, () => t()[table].length),
  }
}

export type Repo = ReturnType<typeof createRepo>
