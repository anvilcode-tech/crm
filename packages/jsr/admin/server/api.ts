// The admin API of the prototypes, mounted at /api/admin: the same routes, bodies, statuses and messages as `packages/admin_api` (login, me, logout, users, roles,
// permissions, sessions, tasks), shared by every service. Lists answer `{ total, items }`. Everything but `/login` needs the bearer token of a session; every
// management route needs ONE permission `module.model.action` (permissions.ts; the `admin` role passes every check): 401 without a session, 403 without it.
//
// `createAdminApi(host)` makes the app for one service (see `AdminBackendHost`); the service mounts `api.app` and adds its own routes to it with
// `api.require('<module>.<model>.<action>', ...)` (teamfind: the moderation queue). The data is read from `host.tables()` and goes through the host's trace runner, so every call is a `db` event with its query.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { avatarOf, CAST, emailOf } from '@lab/cast'
import { Hono, type Context } from 'hono'
import { createTaskEngine, TaskError, type TaskEngine } from './tasks.ts'
import { canManage, hasPermission, isBuiltinPermission, isSuperuser, parsePermission, permissionName, permissionsOfUser, PERMISSION_RE } from './permissions.ts'
import type { AdminBackendHost, AdminSessionRow, AdminUserRow, PermissionRow, RoleRow, TaskRow } from './types.ts'

/** The one thing the shared app needs from the Hono context of the host: the trace step. */
export type AdminEnv = { Variables: { step: <T>(name: string, fn: () => Promise<T> | T) => Promise<T> } }
type C<E extends AdminEnv = AdminEnv> = Context<E>

const iso = (ms: number) => new Date(ms).toISOString()
const q = (v: unknown) => JSON.stringify(v)
const list = <T>(items: T[]) => ({ total: items.length, items })
const SESSION_DAYS = 30
export const err = (c: Context<any>, status: 400 | 401 | 403 | 404 | 409 | 422 | 429, message: string) => (c as unknown as C).json({ error: message }, status)
export const body = async <T>(c: Context<any>): Promise<Partial<T>> => (((await (c as unknown as C).req.json().catch(() => ({}))) ?? {}) as Partial<T>)

// --- the checks of packages/auth ---------------------------------------------------------------------------------------------------------
const checkEmail = (email: string): string | null => {
  const e = email.trim().toLowerCase()
  return e.includes('@') && e.length >= 3 ? e : null
}
const checkName = (_what: string, name: string): string | null => {
  const n = name.trim()
  return !n || [...n].length > 64 || /\s/.test(n) ? null : n
}
const nameError = (what: string) => `${what} name must be 1–64 chars without spaces (e.g. \`shop-admin\`)`

/** `device_label` of packages/auth: "Chrome · macOS" from a user agent. */
/** The picture of a person of the cast, when the users of the app have none of their own (the dev server only, like the real admin on the local stack and staging). */
const castAvatar = (email: string) => { const p = CAST.find((x) => emailOf(x.slug) === email); return p ? avatarOf(p.slug) : null }

export function deviceLabel(ua: string): string {
  const browser = ua.includes('Edg/') ? 'Edge' : ua.includes('Firefox/') ? 'Firefox' : ua.includes('Chrome/') ? 'Chrome' : ua.includes('Safari/') ? 'Safari' : !ua ? 'Unknown' : 'Other'
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : ua.includes('Android') ? 'Android' : ua.includes('Mac OS X') ? 'macOS' : ua.includes('Windows') ? 'Windows' : ua.includes('Linux') ? 'Linux' : ''
  return os ? `${browser} · ${os}` : browser
}

/** A new session row of a person (the login of the cabinet or the admin, the debug facade). */
export function newAdminSession(nextId: (prefix: string) => string, userId: string, device = 'Unknown', ip = ''): AdminSessionRow {
  const now = Date.now()
  return { id: `tok_${Math.random().toString(36).slice(2, 12)}`, sid: nextId('sess'), userId, createdAt: now, lastActive: now, device, ip }
}

export function createAdminApi<U extends AdminUserRow>(host: AdminBackendHost<U>) {
  const hash = host.hashPassword ?? ((p: string) => `h:${p}`)
  const t = () => host.tables()
  const engine: TaskEngine = createTaskEngine(host)

  // --- shapes -----------------------------------------------------------------------------------------------------------------------------
  const adminUser = (u: U) => ({ id: u.id, email: u.email, is_email_verified: host.isConfirmed(u), profile: { name: u.name, avatar_url: (u as { avatar?: string | null }).avatar ?? castAvatar(u.email) }, created_at: iso(u.createdAt) })
  const roleOf = (r: RoleRow) => ({ id: r.id, name: r.name })
  /** The effective permission names of a person: the union over his roles (sorted); the `admin` role has every existing one. */
  const permissionsOf = (u: U): string[] => [...permissionsOfUser(t(), u)].sort()
  const permissionView = (p: PermissionRow) => ({ id: p.id, name: p.name, ...(parsePermission(p.name) ?? { module: '', model: '', action: '' }), built_in: isBuiltinPermission(p.name) })
  const identity = (u: U, sessionId: string) => ({ user: adminUser(u), session_id: sessionId, roles: [...u.roleNames], permissions: permissionsOf(u) })
  const userDetail = (u: U) => ({ ...adminUser(u), roles: t().roles.filter((r) => u.roleNames.includes(r.name)).sort((a, b) => a.name.localeCompare(b.name)).map(roleOf) })
  const roleDetail = (r: RoleRow) => ({
    id: r.id,
    name: r.name,
    permissions: t().permissions.filter((p) => r.permissionIds.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name)).map(permissionView),
    user_count: t().users.filter((u) => u.roleNames.includes(r.name)).length,
  })
  const sessionView = (s: AdminSessionRow) => ({
    id: s.sid, user_id: s.userId, user_email: t().users.find((u) => u.id === s.userId)?.email ?? '',
    started_at: iso(s.createdAt), last_active: iso(s.lastActive), expires_at: iso(s.createdAt + SESSION_DAYS * 86_400_000), device: s.device, ip: s.ip,
  })

  // --- the repository: every call goes through the host's runner (a `db` trace event with the query) ----------------------------------------
  const repo = (c: unknown) => {
    const run = host.run(c)
    const iso0 = () => new Date().toISOString()
    return {
      users: () => run('users', 'SELECT', 'SELECT * FROM users ORDER BY createdAt DESC', {}, () => [...t().users].sort((a, b) => b.createdAt - a.createdAt), (r) => r),
      user: (id: string) => run('users', 'SELECT', `SELECT * FROM users WHERE id = ${q(id)}`, { id }, () => t().users.find((u) => u.id === id) ?? null),
      userByEmail: (email: string) => run('users', 'SELECT', `SELECT * FROM users WHERE email = ${q(email)} LIMIT 1`, { email }, () => t().users.find((u) => u.email === email) ?? null),
      /** One write for the account fields the admin edits. */
      patchUser: (id: string, set: Partial<Pick<AdminUserRow, 'email' | 'name' | 'roleNames' | 'passwordHash'> & { emailConfirmed: boolean }>) =>
        run('users', 'UPDATE', `UPDATE users SET ${Object.keys(set).map((k) => (k === 'passwordHash' ? "passwordHash = '***'" : `${k} = ${q((set as Record<string, unknown>)[k])}`)).join(', ')} WHERE id = ${q(id)}`, { id, ...set, ...(set.passwordHash ? { passwordHash: '***' } : {}) }, () => {
          const row = t().users.find((u) => u.id === id)
          if (!row) return null
          const { emailConfirmed: _confirmed, ...own } = set
          Object.assign(row, own)
          host.afterPatch?.(row, set)
          return row
        }),

      session: (token: string) => run('sessions', 'SELECT', `SELECT * FROM sessions WHERE id = ${q(token)}`, { token }, () => t().sessions.find((s) => s.id === token) ?? null),
      insertSession: (userId: string, device: string, ip: string) =>
        run('sessions', 'INSERT', `INSERT INTO sessions (id, userId, device, ip) VALUES ('<new token>', ${q(userId)}, ${q(device)}, ${q(ip)})`, { userId, device, ip }, () => {
          const row = newAdminSession(host.nextId, userId, device, ip)
          t().sessions.push(row)
          return row
        }),
      deleteSession: (token: string) =>
        run('sessions', 'DELETE', `DELETE FROM sessions WHERE id = ${q(token)}`, { token }, () => {
          t().sessions = t().sessions.filter((s) => s.id !== token)
          return null
        }),
      deleteSessionsOfUser: (userId: string) =>
        run('sessions', 'DELETE', `DELETE FROM sessions WHERE userId = ${q(userId)}`, { userId }, () => {
          t().sessions = t().sessions.filter((x) => x.userId !== userId)
          return null
        }),
      sessions: (userId?: string) =>
        run('sessions', 'SELECT', `SELECT * FROM sessions${userId ? ` WHERE userId = ${q(userId)}` : ''} ORDER BY lastActive DESC`, { userId }, () => t().sessions.filter((s) => !userId || s.userId === userId).sort((a, b) => b.lastActive - a.lastActive), (r) => r),
      sessionBySid: (sid: string) => run('sessions', 'SELECT', `SELECT * FROM sessions WHERE sid = ${q(sid)}`, { sid }, () => t().sessions.find((s) => s.sid === sid) ?? null),
      deleteSessionBySid: (sid: string) =>
        run('sessions', 'DELETE', `DELETE FROM sessions WHERE sid = ${q(sid)}`, { sid }, () => {
          t().sessions = t().sessions.filter((s) => s.sid !== sid)
          return null
        }),

      roles: () => run('roles', 'SELECT', 'SELECT * FROM roles ORDER BY name', {}, () => [...t().roles].sort((a, b) => a.name.localeCompare(b.name)), (r) => r),
      role: (id: string) => run('roles', 'SELECT', `SELECT * FROM roles WHERE id = ${q(id)}`, { id }, () => t().roles.find((r) => r.id === id) ?? null),
      insertRole: (name: string) =>
        run('roles', 'INSERT', `INSERT INTO roles (name) VALUES (${q(name)})`, { name }, () => {
          const row: RoleRow = { id: host.nextId('role'), name, permissionIds: [], created_at: iso0() }
          t().roles.push(row)
          return row
        }),
      /** Renames a role; the people who carry it keep it under the new name. */
      renameRole: (id: string, name: string) =>
        run('roles', 'UPDATE', `UPDATE roles SET name = ${q(name)} WHERE id = ${q(id)}`, { id, name }, () => {
          const row = t().roles.find((r) => r.id === id)
          if (!row) return null
          for (const u of t().users) u.roleNames = u.roleNames.map((n) => (n === row.name ? name : n))
          row.name = name
          return row
        }),
      setRolePermissions: (id: string, permissionIds: string[]) =>
        run('roles', 'UPDATE', `UPDATE roles SET permissionIds = ${q(permissionIds)} WHERE id = ${q(id)}`, { id, permissionIds }, () => {
          const row = t().roles.find((r) => r.id === id)
          if (row) row.permissionIds = [...new Set(permissionIds)]
          return row ?? null
        }),
      /** Deletes a role and takes it off every person. */
      deleteRole: (id: string) =>
        run('roles', 'DELETE', `DELETE FROM roles WHERE id = ${q(id)}`, { id }, () => {
          const row = t().roles.find((r) => r.id === id)
          if (row) for (const u of t().users) u.roleNames = u.roleNames.filter((n) => n !== row.name)
          t().roles = t().roles.filter((r) => r.id !== id)
          return null
        }),
      permissions: () => run('permissions', 'SELECT', 'SELECT * FROM permissions ORDER BY name', {}, () => [...t().permissions].sort((a, b) => a.name.localeCompare(b.name)), (r) => r),
      permission: (id: string) => run('permissions', 'SELECT', `SELECT * FROM permissions WHERE id = ${q(id)}`, { id }, () => t().permissions.find((p) => p.id === id) ?? null),
      insertPermission: (name: string) =>
        run('permissions', 'INSERT', `INSERT INTO permissions (name) VALUES (${q(name)})`, { name }, () => {
          const row: PermissionRow = { id: host.nextId('perm'), name, created_at: iso0() }
          t().permissions.push(row)
          return row
        }),
      renamePermission: (id: string, name: string) =>
        run('permissions', 'UPDATE', `UPDATE permissions SET name = ${q(name)} WHERE id = ${q(id)}`, { id, name }, () => {
          const row = t().permissions.find((p) => p.id === id)
          if (row) row.name = name
          return row ?? null
        }),
      deletePermission: (id: string) =>
        run('permissions', 'DELETE', `DELETE FROM permissions WHERE id = ${q(id)}`, { id }, () => {
          for (const r of t().roles) r.permissionIds = r.permissionIds.filter((p) => p !== id)
          t().permissions = t().permissions.filter((p) => p.id !== id)
          return null
        }),

      tasks: () => run('tasks', 'SELECT', 'SELECT * FROM tasks ORDER BY created_at DESC', {}, () => [...t().tasks].sort((a, b) => b.created_at.localeCompare(a.created_at)), (r) => r),
      task: (id: string) => run('tasks', 'SELECT', `SELECT * FROM tasks WHERE id = ${q(id)}`, { id }, () => t().tasks.find((x) => x.id === id) ?? null),
    }
  }

  // --- the gate ---------------------------------------------------------------------------------------------------------------------------
  type Me = { user: U; session: AdminSessionRow }
  async function sessionOf(c: C): Promise<Me | null> {
    const auth = c.req.header('authorization')
    if (!auth?.startsWith('Bearer ')) return null
    const r = repo(c)
    const session = await r.session(auth.slice(7))
    const user = session && (await r.user(session.userId))
    return session && user ? { user, session } : null
  }

  /** The permissions a person may hand out: a superuser all of them, anybody else only those he carries himself (no climbing up through a role). */
  const mayGrant = (u: U, ids: string[]) => isSuperuser(u) || ids.every((id) => { const p = t().permissions.find((x) => x.id === id); return !!p && hasPermission(t(), u, p.name) })
  const mayGrantRoles = (u: U, roles: RoleRow[]) => isSuperuser(u) || (!roles.some((r) => r.name === 'admin') && roles.every((r) => mayGrant(u, r.permissionIds)))

  /**
   * Runs a handler of a route that needs one permission (`'auth.users.edit'`): 401 without a session, 403 without the permission (`forbidden: <permission>`);
   * a TaskError becomes its status. `E` is the Env of the host's own Hono app.
   */
  function require<E extends AdminEnv = AdminEnv>(permission: string, fn: (c: C<E>, me: Me) => Promise<Response> | Response) {
    if (!PERMISSION_RE.test(permission)) throw new Error(`bad permission name: ${permission}`)
    return async (c: C<E>) => {
      const me = await sessionOf(c as unknown as C)
      if (!me) return err(c, 401, 'unauthorized')
      if (!hasPermission(t(), me.user, permission)) return err(c, 403, `forbidden: ${permission}`)
      try {
        return await fn(c, me)
      } catch (e) {
        if (e instanceof TaskError) return err(c, e.status, e.message)
        throw e
      }
    }
  }
  const P = { users: (a: string) => permissionName('auth', 'users', a), roles: (a: string) => permissionName('auth', 'roles', a), permissions: (a: string) => permissionName('auth', 'permissions', a), sessions: (a: string) => permissionName('auth', 'sessions', a), tasks: (a: string) => permissionName('system', 'tasks', a) }

  const app = new Hono<AdminEnv>()

  // --- session ----------------------------------------------------------------------------------------------------------------------------
  app.post('/login', async (c) => {
    const { email, password } = await body<{ email: string; password: string }>(c)
    const r = repo(c)
    const user = await r.userByEmail(String(email ?? '').trim().toLowerCase())
    const ok = await c.var.step('check password', async () => !!user && user.passwordHash === hash(String(password)))
    if (!user || !ok) return err(c, 401, 'invalid email or password')
    const device = c.req.header('x-lab-device') || deviceLabel(c.req.header('user-agent') ?? '')
    const session = await r.insertSession(user.id, device, c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? '')
    return c.json({ token: session.id, ...identity(user, session.sid) })
  })
  app.get('/me', async (c) => {
    const me = await sessionOf(c)
    return me ? c.json(identity(me.user, me.session.sid)) : err(c, 401, 'unauthorized')
  })
  app.post('/logout', async (c) => {
    const me = await sessionOf(c)
    if (!me) return err(c, 401, 'unauthorized')
    await repo(c).deleteSession(me.session.id)
    return c.body(null, 204)
  })
  app.post('/logout-all', async (c) => {
    const me = await sessionOf(c)
    if (!me) return err(c, 401, 'unauthorized')
    await repo(c).deleteSessionsOfUser(me.user.id)
    return c.body(null, 204)
  })

  // --- users ------------------------------------------------------------------------------------------------------------------------------
  app.get('/users', require(P.users('list'), async (c) => c.json(list((await repo(c).users()).map(userDetail)))))
  app.get('/users/:id', require(P.users('list'), async (c) => {
    const u = await repo(c).user(c.req.param('id') ?? '')
    return u ? c.json(userDetail(u)) : err(c, 404, `not found: user ${c.req.param('id')}`)
  }))
  app.post('/users', require(P.users('create'), async (c, me) => {
    const r = repo(c)
    const b = await body<{ email: string; password: string; is_email_verified: boolean; profile: { name?: string }; role_ids: string[] }>(c)
    const email = checkEmail(String(b.email ?? ''))
    if (!email) return err(c, 400, 'invalid email')
    if (String(b.password ?? '').length < 8) return err(c, 400, 'password must be at least 8 characters')
    if (await r.userByEmail(email)) return err(c, 409, `already exists: user ${email}`)
    const roles: RoleRow[] = []
    for (const id of b.role_ids ?? []) {
      const role = await r.role(id)
      if (!role) return err(c, 404, `not found: role ${id}`)
      roles.push(role)
    }
    if (!mayGrantRoles(me.user, roles)) return err(c, 403, 'forbidden: you cannot grant roles that carry permissions you do not have')
    if (b.is_email_verified && !hasPermission(t(), me.user, P.users('activate'))) return err(c, 403, `forbidden: ${P.users('activate')}`)
    const verified = !!b.is_email_verified
    const name = String(b.profile?.name ?? '').trim() || email.split('@')[0]!
    const row = await host.createUser(c, { name, email, emailConfirmed: verified, passwordHash: hash(String(b.password)) })
    const done = (await r.patchUser(row.id, { emailConfirmed: verified, roleNames: roles.map((x) => x.name) }))!
    return c.json(userDetail(done), 201)
  }))
  app.put('/users/:id', require(P.users('edit'), async (c, me) => {
    const r = repo(c)
    const id = c.req.param('id') ?? ''
    const user = await r.user(id)
    if (!user) return err(c, 404, `not found: user ${id}`)
    const b = await body<{ email: string; password: string; is_email_verified: boolean; profile: { name?: string } }>(c)
    const set: Parameters<typeof r.patchUser>[1] = {}
    if (b.email !== undefined) {
      const email = checkEmail(String(b.email))
      if (!email) return err(c, 400, 'invalid email')
      const other = await r.userByEmail(email)
      if (other && other.id !== id) return err(c, 409, `already exists: user ${email}`)
      set.email = email
    }
    if (b.password !== undefined) {
      if (String(b.password).length < 8) return err(c, 400, 'password must be at least 8 characters')
      set.passwordHash = hash(String(b.password))
    }
    if (b.is_email_verified !== undefined) {
      if (!!b.is_email_verified !== host.isConfirmed(user) && !hasPermission(t(), me.user, P.users('activate'))) return err(c, 403, `forbidden: ${P.users('activate')}`)
      set.emailConfirmed = !!b.is_email_verified
    }
    if (b.profile && typeof b.profile.name === 'string' && b.profile.name.trim()) set.name = b.profile.name.trim()
    const done = (await r.patchUser(id, set))!
    if (set.passwordHash) await r.deleteSessionsOfUser(id) // a changed password ends every session of that user
    return c.json(userDetail(done))
  }))
  app.delete('/users/:id', require(P.users('remove'), async (c, me) => {
    const id = c.req.param('id') ?? ''
    if (id === me.user.id) return err(c, 400, 'you cannot delete your own account')
    if (!(await repo(c).user(id))) return err(c, 404, `not found: user ${id}`)
    await host.deleteAccount(c, id)
    return c.body(null, 204)
  }))
  app.put('/users/:id/roles', require(P.users('edit'), async (c, me) => {
    const r = repo(c)
    const id = c.req.param('id') ?? ''
    const { ids } = await body<{ ids: string[] }>(c)
    const target = await r.user(id)
    if (!target) return err(c, 404, `not found: user ${id}`)
    const roles = await r.roles()
    const picked: RoleRow[] = []
    for (const rid of ids ?? []) {
      const role = roles.find((x) => x.id === rid)
      if (!role) return err(c, 404, `not found: role ${rid}`)
      picked.push(role)
    }
    // only the roles that change (given or taken away) are checked: a role the person already carries and you cannot grant stays as it is
    const changed = [...picked.filter((x) => !target.roleNames.includes(x.name)), ...roles.filter((x) => target.roleNames.includes(x.name) && !picked.some((p) => p.id === x.id))]
    if (!mayGrantRoles(me.user, changed)) return err(c, 403, 'forbidden: you cannot grant roles that carry permissions you do not have')
    // locking yourself out of the admin is never intended
    if (id === me.user.id && me.user.roleNames.includes('admin') && !picked.some((x) => x.name === 'admin')) return err(c, 400, 'you cannot remove the `admin` role from yourself')
    return c.json(userDetail((await r.patchUser(id, { roleNames: picked.map((x) => x.name) }))!))
  }))
  app.get('/users/:id/sessions', require(P.sessions('list'), async (c) => {
    const r = repo(c)
    const id = c.req.param('id') ?? ''
    if (!(await r.user(id))) return err(c, 404, `not found: user ${id}`)
    return c.json(list((await r.sessions(id)).map(sessionView)))
  }))

  // --- roles ------------------------------------------------------------------------------------------------------------------------------
  app.get('/roles', require(P.roles('list'), async (c) => c.json(list((await repo(c).roles()).map(roleDetail)))))
  app.get('/roles/:id', require(P.roles('list'), async (c) => {
    const role = (await repo(c).roles()).find((x) => x.id === c.req.param('id'))
    return role ? c.json(roleDetail(role)) : err(c, 404, `not found: role ${c.req.param('id')}`)
  }))
  app.post('/roles', require(P.roles('create'), async (c) => {
    const r = repo(c)
    const name = checkName('role', String((await body<{ name: string }>(c)).name ?? ''))
    if (!name) return err(c, 400, nameError('role'))
    if ((await r.roles()).some((x) => x.name === name)) return err(c, 409, `already exists: role ${name}`)
    return c.json(roleOf(await r.insertRole(name)), 201)
  }))
  app.put('/roles/:id', require(P.roles('edit'), async (c) => {
    const r = repo(c)
    const name = checkName('role', String((await body<{ name: string }>(c)).name ?? ''))
    if (!name) return err(c, 400, nameError('role'))
    const id = c.req.param('id') ?? ''
    const role = await r.role(id)
    if (!role) return err(c, 404, `not found: role ${id}`)
    if (role.name === 'admin' && name !== role.name) return err(c, 400, 'the `admin` role cannot be renamed')
    if ((await r.roles()).some((x) => x.name === name && x.id !== id)) return err(c, 409, `already exists: role ${name}`)
    return c.json(roleOf((await r.renameRole(id, name))!))
  }))
  app.delete('/roles/:id', require(P.roles('remove'), async (c) => {
    const r = repo(c)
    const id = c.req.param('id') ?? ''
    const role = await r.role(id)
    if (!role) return err(c, 404, `not found: role ${id}`)
    if (role.name === 'admin') return err(c, 400, 'the `admin` role cannot be deleted')
    await r.deleteRole(id)
    return c.body(null, 204)
  }))
  app.put('/roles/:id/permissions', require(P.roles('edit'), async (c, me) => {
    const r = repo(c)
    const id = c.req.param('id') ?? ''
    if (!(await r.role(id))) return err(c, 404, `not found: role ${id}`)
    const { ids } = await body<{ ids: string[] }>(c)
    const known = new Set((await r.permissions()).map((p) => p.id))
    const missing = (ids ?? []).find((p) => !known.has(p))
    if (missing) return err(c, 404, `not found: permission ${missing}`)
    const before = (await r.role(id))!.permissionIds
    const now = new Set(ids ?? [])
    const changed = [...[...now].filter((x) => !before.includes(x)), ...before.filter((x) => !now.has(x))] // given or taken away
    if (!mayGrant(me.user, changed)) return err(c, 403, 'forbidden: you cannot grant permissions you do not have')
    await r.setRolePermissions(id, ids ?? [])
    return c.body(null, 204)
  }))

  // --- permissions ------------------------------------------------------------------------------------------------------------------------
  /** The name of a permission from a body: `{ module, model, action }` or `{ name: 'module.model.action' }`. Null when it is not a valid one. */
  const nameFrom = (b: { module?: string; model?: string; action?: string; name?: string }): string | null => {
    const raw = b.name !== undefined ? String(b.name) : permissionName(String(b.module ?? ''), String(b.model ?? ''), String(b.action ?? ''))
    const name = raw.trim().toLowerCase()
    return PERMISSION_RE.test(name) ? name : null
  }
  const permissionError = 'a permission is `module.model.action`: three parts of lowercase letters, digits and dashes (e.g. `auth.users.list`)'
  app.get('/permissions', require(P.permissions('list'), async (c) => {
    const r = repo(c)
    const roles = await r.roles()
    return c.json(list((await r.permissions()).map((p) => ({ ...permissionView(p), roles: roles.filter((x) => x.permissionIds.includes(p.id)).map((x) => x.name).sort() }))))
  }))
  app.get('/permissions/:id', require(P.permissions('list'), async (c) => {
    const r = repo(c)
    const p = (await r.permissions()).find((x) => x.id === c.req.param('id'))
    if (!p) return err(c, 404, `not found: permission ${c.req.param('id')}`)
    return c.json({ ...permissionView(p), roles: (await r.roles()).filter((x) => x.permissionIds.includes(p.id)).map((x) => x.name).sort() })
  }))
  app.post('/permissions', require(P.permissions('create'), async (c) => {
    const r = repo(c)
    const name = nameFrom(await body(c))
    if (!name) return err(c, 400, permissionError)
    if ((await r.permissions()).some((p) => p.name === name)) return err(c, 409, `already exists: permission ${name}`)
    return c.json(permissionView(await r.insertPermission(name)), 201)
  }))
  app.put('/permissions/:id', require(P.permissions('edit'), async (c) => {
    const r = repo(c)
    const name = nameFrom(await body(c))
    if (!name) return err(c, 400, permissionError)
    const id = c.req.param('id') ?? ''
    const was = await r.permission(id)
    if (!was) return err(c, 404, `not found: permission ${id}`)
    if (isBuiltinPermission(was.name)) return err(c, 400, 'a built-in permission cannot be renamed')
    if ((await r.permissions()).some((p) => p.name === name && p.id !== id)) return err(c, 409, `already exists: permission ${name}`)
    return c.json(permissionView((await r.renamePermission(id, name))!))
  }))
  app.delete('/permissions/:id', require(P.permissions('remove'), async (c) => {
    const r = repo(c)
    const id = c.req.param('id') ?? ''
    const p = await r.permission(id)
    if (!p) return err(c, 404, `not found: permission ${id}`)
    if (isBuiltinPermission(p.name)) return err(c, 400, 'a built-in permission cannot be deleted')
    await r.deletePermission(id)
    return c.body(null, 204)
  }))

  // --- the catalog -------------------------------------------------------------------------------------------------------------------------
  // What an interface needs to draw the pickers and to work out what a person may do: ALL roles with their permission names and ALL permissions. For anybody who
  // opens the admin (the `admin` role or any permission); the lists of the Roles and Permissions pages stay behind their own permissions.
  app.get('/access', async (c) => {
    const me = await sessionOf(c)
    if (!me) return err(c, 401, 'unauthorized')
    if (!canManage(t(), me.user)) return err(c, 403, 'forbidden: no admin permission')
    const r = repo(c)
    const perms = await r.permissions()
    const byId = new Map(perms.map((p) => [p.id, p.name]))
    return c.json({
      roles: (await r.roles()).map((x) => ({ id: x.id, name: x.name, superuser: x.name === 'admin', permissions: x.permissionIds.map((id) => byId.get(id) ?? '').filter(Boolean).sort() })),
      permissions: perms.map(permissionView),
    })
  })

  // --- sessions ---------------------------------------------------------------------------------------------------------------------------
  app.get('/sessions', require(P.sessions('list'), async (c) => c.json(list((await repo(c).sessions()).map(sessionView)))))
  app.delete('/sessions/:id', require(P.sessions('remove'), async (c) => {
    const r = repo(c)
    const id = c.req.param('id') ?? ''
    if (!(await r.sessionBySid(id))) return err(c, 404, `not found: session ${id}`)
    await r.deleteSessionBySid(id)
    return c.body(null, 204)
  }))

  // --- system tasks -----------------------------------------------------------------------------------------------------------------------
  app.get('/tasks', require(P.tasks('list'), async (c) => (engine.ensureScheduler(), c.json(list(await repo(c).tasks())))))
  app.post('/tasks', require(P.tasks('create'), async (c) => c.json(engine.createTask((await body(c)) as Parameters<TaskEngine['createTask']>[0]), 201)))
  app.get('/tasks/handlers', require(P.tasks('list'), (c) => c.json(list(engine.handlers()))))
  app.get('/tasks/actions', require(P.tasks('list'), (c) => c.json(list(engine.actions()))))
  app.post('/tasks/actions/:name/open', require(P.tasks('edit'), (c) => c.json(engine.openAction(c.req.param('name') ?? ''))))
  app.post('/tasks/actions/:name/run', require(P.tasks('run'), (c) => c.json(engine.runAction(c.req.param('name') ?? ''))))
  app.get('/tasks/:id', require(P.tasks('list'), async (c) => {
    const task: TaskRow | null = await repo(c).task(c.req.param('id') ?? '')
    return task ? c.json(task) : err(c, 404, `not found: task ${c.req.param('id')}`)
  }))
  app.put('/tasks/:id', require(P.tasks('edit'), async (c) => c.json(engine.updateTask(c.req.param('id') ?? '', (await body(c)) as Parameters<TaskEngine['updateTask']>[1]))))
  app.delete('/tasks/:id', require(P.tasks('remove'), (c) => (engine.deleteTask(c.req.param('id') ?? ''), c.body(null, 204))))
  app.post('/tasks/:id/run', require(P.tasks('run'), (c) => c.json(engine.runTask(c.req.param('id') ?? ''))))
  app.post('/tasks/:id/pause', require(P.tasks('run'), (c) => c.json(engine.pauseTask(c.req.param('id') ?? ''))))
  app.post('/tasks/:id/resume', require(P.tasks('run'), (c) => c.json(engine.resumeTask(c.req.param('id') ?? ''))))
  app.post('/tasks/:id/cancel', require(P.tasks('cancel'), (c) => c.json(engine.cancelTask(c.req.param('id') ?? ''))))

  return { app, require, sessionOf, identity, userDetail, engine, repo, canManage: (u: { roleNames: string[] }) => canManage(t(), u), can: (u: { roleNames: string[] }, permission: string) => hasPermission(t(), u, permission) }
}
export type AdminApi<U extends AdminUserRow = AdminUserRow> = ReturnType<typeof createAdminApi<U>>
