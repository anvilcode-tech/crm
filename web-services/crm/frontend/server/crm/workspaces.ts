// Organizations, workspaces and their members: the isolation of the SaaS (backend/src/services/workspaces.rs). A client signs up, creates a workspace (the first one makes
// their organization) and invites people to it; every CRM record belongs to one workspace. A request names its workspace in the header `X-Workspace` (the id); without it the
// first workspace of the person (by membership order) is taken. A workspace the person is not a member of is 404 `Workspace not found`, the same as one that does not exist;
// a person without any workspace gets 409 `Create a workspace first`. Roles: `owner` (one per workspace, cannot leave), `admin` (manages the team and the workspace), `member`.
import { Hono, type MiddlewareHandler } from 'hono'
import { CURRENCIES, INVITE_ROLES, InviteInput, WorkspaceInput, type AdminOrganization, type AdminOrganizationDetail, type Invite, type Member, type Workspace, type WorkspaceRole, type Team } from '../../shared/schemas'
import type { Env } from '../app'
import { createRepo, handleOf, nowIso, type Repo } from '../db/repo'
import type { CrmTable, MemberRow, OrganizationRow, WorkspaceRow, UserRow } from '../db/store'
import { body, fail, me, trim, validEmail, type C } from './util'
import { memberFields, people } from './people'

export const HEADER = 'x-workspace'

/** The workspace of a request and the person in it (`Scope` of the backend). */
export interface Scope {
  user: UserRow
  workspace: WorkspaceRow
  role: WorkspaceRole
}

/** The people fields of a new membership (CRM-10): no position, no salary, the usual month. */
export const NEW_MEMBER = { position_id: null, salary_minor: 0, hours_per_month: 165 }

export const canManage = (s: Scope) => s.role === 'owner' || s.role === 'admin'
export const notManager = (c: C) => fail(c, 403, 'Only the owner or an admin of the workspace can do this')
export const scopeOf = (c: C): Scope => c.var.scope!

/** Invitations to the address of the person become memberships (`accept_invites`). */
async function acceptInvites(repo: Repo, user: UserRow): Promise<void> {
  const email = user.email.toLowerCase()
  for (const inv of await repo.tenants('workspace_invites', `email = '${email}'`, (i) => i.email === email)) {
    const exists = (await repo.tenants('workspace_members', `workspace_id = '${inv.workspace_id}' AND user_id = '${user.id}'`, (m) => m.workspace_id === inv.workspace_id && m.user_id === user.id)).length > 0
    if (!exists) await repo.tenantInsert('workspace_members', 'member', { workspace_id: inv.workspace_id, user_id: user.id, role: inv.role, created_at: nowIso(), ...NEW_MEMBER })
    await repo.tenantRemove('workspace_invites', inv.id)
  }
}

/** The memberships of a person, the oldest first. */
const membershipsOf = (repo: Repo, user: UserRow) => repo.tenants('workspace_members', `user_id = '${user.id}' ORDER BY id`, (m) => m.user_id === user.id)

/** The scope of a person for a workspace id (or their first workspace); an error text and its status otherwise. */
async function resolve(repo: Repo, user: UserRow, wanted: string | null): Promise<Scope | { status: 404 | 409; error: string }> {
  await acceptInvites(repo, user)
  const mine = await membershipsOf(repo, user)
  const membership = wanted === null ? mine[0] : mine.find((m) => m.workspace_id === wanted)
  if (!membership) return wanted === null ? { status: 409, error: 'Create a workspace first' } : { status: 404, error: 'Workspace not found' }
  const workspace = (await repo.tenants('workspaces', `id = '${membership.workspace_id}'`, (p) => p.id === membership.workspace_id))[0]
  if (!workspace) return { status: 404, error: 'Workspace not found' }
  return { user, workspace, role: membership.role }
}

/** The routes outside a workspace: who is signed in, the list of workspaces (and making one), the support view of the admin. */
const UNSCOPED = /^\/(me|workspaces|admin\/organizations(\/[^/]+)?)\/?$/

/** Finds the workspace of the request; the data routes then get a repo that sees only that workspace. */
export const workspaceScope: MiddlewareHandler<Env> = async (c, next) => {
  const path = c.req.path.replace(/^\/api\/crm/, '')
  if (UNSCOPED.test(path)) return next()
  const wanted = trim(c.req.header(HEADER)) || null
  const s = await resolve(c.var.repo, me(c), wanted)
  if ('error' in s) return fail(c, s.status, s.error)
  c.set('scope', s)
  c.set('repo', createRepo(c.var.ctx, s.workspace.id))
  return next()
}

// --- workspaces ------------------------------------------------------------------------------------------------------------------------------------
export const workspaces = new Hono<Env>()

const membersOf = async (repo: Repo, pid: string) => (await repo.tenants('workspace_members', `workspace_id = '${pid}'`, (m) => m.workspace_id === pid)).length
const orgOf = async (repo: Repo, id: string) => (await repo.tenants('organizations', `id = '${id}'`, (o) => o.id === id))[0] ?? null

function workspaceView(p: WorkspaceRow, org: OrganizationRow | null, role: WorkspaceRole, members: number): Workspace {
  return { id: p.id, name: p.name, description: p.description, currency: p.currency, created_at: p.created_at, organization: org ? { id: org.id, name: org.name } : null, role, members }
}

function checkWorkspace(input: { name: string; description?: string | null; currency?: string | null }) {
  const name = trim(input.name)
  if (!name) return 'Workspace name is required'
  if ([...name].length > 80) return 'Workspace name must be no longer than 80 characters'
  const currency = trim(input.currency).toUpperCase() || 'RUB'
  if (!(CURRENCIES as readonly string[]).includes(currency)) return `Currency must be one of: ${CURRENCIES.join(', ')}`
  return { name, description: trim(input.description), currency }
}

/** GET /workspaces: the workspaces of the person, the oldest membership first. */
workspaces.get('/workspaces', async (c) => {
  const { repo } = c.var
  const user = me(c)
  await acceptInvites(repo, user)
  const out: Workspace[] = []
  for (const m of await membershipsOf(repo, user)) {
    const p = (await repo.tenants('workspaces', `id = '${m.workspace_id}'`, (x) => x.id === m.workspace_id))[0]
    if (p) out.push(workspaceView(p, await orgOf(repo, p.organization_id), m.role, await membersOf(repo, p.id)))
  }
  return c.json(out)
})

/** POST /workspaces: a new workspace of the person's organization (made with the first workspace), with them as the owner. */
workspaces.post('/workspaces', body(WorkspaceInput), async (c) => {
  const f = checkWorkspace(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const { repo } = c.var
  const user = me(c)
  let org = (await repo.tenants('organizations', `owner_id = '${user.id}' ORDER BY id LIMIT 1`, (o) => o.owner_id === user.id))[0]
  if (!org) org = await repo.tenantInsert('organizations', 'org', { name: trim(user.name) || handleOf(user), owner_id: user.id, created_at: nowIso() })
  const p = await repo.tenantInsert('workspaces', 'workspace', { organization_id: org.id, ...f, created_at: nowIso() })
  await repo.tenantInsert('workspace_members', 'member', { workspace_id: p.id, user_id: user.id, role: 'owner', created_at: nowIso(), ...NEW_MEMBER })
  return c.json(workspaceView(p, org, 'owner', 1), 201)
})

/** GET /workspace: the workspace of the request. */
workspaces.get('/workspace', async (c) => {
  const s = scopeOf(c)
  return c.json(workspaceView(s.workspace, await orgOf(c.var.repo, s.workspace.organization_id), s.role, await membersOf(c.var.repo, s.workspace.id)))
})

/** PUT /workspace: name, description and currency (owner or admin). */
workspaces.put('/workspace', body(WorkspaceInput), async (c) => {
  const s = scopeOf(c)
  if (!canManage(s)) return notManager(c)
  const f = checkWorkspace(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const p = (await c.var.repo.tenantUpdate('workspaces', s.workspace.id, f))!
  return c.json(workspaceView(p, await orgOf(c.var.repo, p.organization_id), s.role, await membersOf(c.var.repo, p.id)))
})

/** DELETE /workspace: the workspace and every record in it (only the owner). */
workspaces.delete('/workspace', async (c) => {
  const s = scopeOf(c)
  if (s.role !== 'owner') return fail(c, 403, 'Only the owner can delete the workspace')
  await c.var.repo.deleteWorkspace(s.workspace.id)
  return c.body(null, 204)
})

// --- the team of a workspace ---------------------------------------------------------------------------------------------------------------------
export function inviteRole(role: string | null | undefined): WorkspaceRole | string {
  const r = trim(role).toLowerCase() || 'member'
  return (INVITE_ROLES as readonly string[]).includes(r) ? (r as WorkspaceRole) : `Role must be one of: ${INVITE_ROLES.join(', ')}`
}
export const isRole = (r: string): r is WorkspaceRole => (INVITE_ROLES as readonly string[]).includes(r)

export async function teamOf(c: C): Promise<Team> {
  const s = scopeOf(c)
  const { repo } = c.var
  const pid = s.workspace.id
  const members: Member[] = []
  for (const m of await repo.tenants('workspace_members', `workspace_id = '${pid}' ORDER BY id`, (x) => x.workspace_id === pid)) {
    const u = await repo.getUser(m.user_id)
    if (u) members.push({ id: m.id, user_id: u.id, name: u.name, email: u.email, handle: handleOf(u), role: m.role, joined_at: m.created_at, me: u.id === s.user.id, ...(await memberFields(c, m)) })
  }
  const invites: Invite[] = (await repo.tenants('workspace_invites', `workspace_id = '${pid}' ORDER BY id`, (i) => i.workspace_id === pid)).map((i) => ({ id: i.id, email: i.email, role: i.role, created_at: i.created_at }))
  return { members, invites, role: s.role, can_manage: canManage(s) }
}

workspaces.get('/team', async (c) => c.json(await teamOf(c)))

/** POST /team/invites: a person with an account joins at once; an address without one waits as an invitation until that person makes a request. */
workspaces.post('/team/invites', body(InviteInput), async (c) => {
  const s = scopeOf(c)
  if (!canManage(s)) return notManager(c)
  const { repo } = c.var
  const input = c.req.valid('json')
  const email = trim(input.email).toLowerCase()
  if (!validEmail(email)) return fail(c, 400, 'A valid email address is required')
  const role = inviteRole(input.role)
  if (!isRole(role)) return fail(c, 400, role)
  const pid = s.workspace.id
  const u = await repo.findUserByEmail(email)
  if (u) {
    if ((await repo.tenants('workspace_members', `workspace_id = '${pid}' AND user_id = '${u.id}'`, (m) => m.workspace_id === pid && m.user_id === u.id)).length) return fail(c, 409, 'This person is already in the workspace')
    await repo.tenantInsert('workspace_members', 'member', { workspace_id: pid, user_id: u.id, role, created_at: nowIso(), ...NEW_MEMBER })
    return c.json({ status: 'added', email, role }, 201)
  }
  if ((await repo.tenants('workspace_invites', `workspace_id = '${pid}' AND email = '${email}'`, (i) => i.workspace_id === pid && i.email === email)).length) return fail(c, 409, 'This address is already invited')
  await repo.tenantInsert('workspace_invites', 'invite', { workspace_id: pid, email, role, invited_by: s.user.id, created_at: nowIso() })
  return c.json({ status: 'invited', email, role }, 201)
})

workspaces.delete('/team/invites/:id', async (c) => {
  const s = scopeOf(c)
  if (!canManage(s)) return notManager(c)
  const id = c.req.param('id')
  const row = (await c.var.repo.tenants('workspace_invites', `id = '${id}'`, (i) => i.id === id && i.workspace_id === s.workspace.id))[0]
  if (!row) return fail(c, 404, 'Invitation not found')
  await c.var.repo.tenantRemove('workspace_invites', row.id)
  return c.body(null, 204)
})

export async function memberOf(c: C, id: string): Promise<MemberRow | undefined> {
  const pid = scopeOf(c).workspace.id
  return (await c.var.repo.tenants('workspace_members', `id = '${id}'`, (m) => m.id === id && m.workspace_id === pid))[0]
}

/** DELETE /team/members/{id}: a manager removes a member, anybody but the owner may leave. */
workspaces.delete('/team/members/:id', async (c) => {
  const s = scopeOf(c)
  const m = await memberOf(c, c.req.param('id'))
  if (!m) return fail(c, 404, 'Member not found')
  if (m.user_id !== s.user.id && !canManage(s)) return notManager(c)
  if (m.role === 'owner') return fail(c, 400, 'The owner cannot leave the workspace')
  await c.var.repo.tenantRemove('workspace_members', m.id)
  return c.body(null, 204)
})

workspaces.route('/', people)

// --- the support view of the internal admin (the `admin` role only) ------------------------------------------------------------------------
const SCOPED_TABLES: [string, string, CrmTable][] = [
  ['customers', 'Customers', 'customers'],
  ['orders', 'Orders', 'orders'],
  ['sellers', 'Sellers', 'sellers'],
  ['finance_entries', 'Finance entries', 'finance_entries'],
  ['leads', 'Leads', 'leads'],
  ['contacts', 'Contacts', 'contacts'],
  ['tasks', 'Tasks', 'tasks'],
  ['products', 'Products', 'products'],
  ['quotes', 'Quotes', 'quotes'],
  ['documents', 'Documents', 'documents'],
  ['support_tickets', 'Support tickets', 'tickets'],
  ['wiki_articles', 'Wiki articles', 'articles'],
  ['projects', 'Projects', 'projects'],
]

const supportOnly = (c: C) => (me(c).roleNames.includes('admin') ? null : c.json({ error: 'forbidden' }, 403))
const ownerView = async (repo: Repo, id: string | null) => {
  const u = id ? await repo.getUser(id) : null
  return u ? { id: u.id, name: u.name, email: u.email } : null
}

workspaces.get('/admin/organizations', async (c) => {
  const denied = supportOnly(c)
  if (denied) return denied
  const { repo } = c.var
  const out: AdminOrganization[] = []
  for (const o of await repo.tenants('organizations', 'ORDER BY id')) {
    const ids = new Set((await repo.tenants('workspaces', `organization_id = '${o.id}'`, (p) => p.organization_id === o.id)).map((p) => p.id))
    const members = ids.size ? (await repo.tenants('workspace_members', 'workspace_id IN (...)', (m) => ids.has(m.workspace_id))).length : 0
    out.push({ id: o.id, name: o.name, created_at: o.created_at, owner: await ownerView(repo, o.owner_id), workspaces: ids.size, members })
  }
  return c.json(out)
})

workspaces.get('/admin/organizations/:id', async (c) => {
  const denied = supportOnly(c)
  if (denied) return denied
  const { repo } = c.var
  const o = await orgOf(repo, c.req.param('id'))
  if (!o) return fail(c, 404, 'Organization not found')
  const list: AdminOrganizationDetail['workspaces'] = []
  for (const p of await repo.tenants('workspaces', `organization_id = '${o.id}' ORDER BY id`, (x) => x.organization_id === o.id)) {
    const members: AdminOrganizationDetail['workspaces'][number]['members'] = []
    for (const m of await repo.tenants('workspace_members', `workspace_id = '${p.id}' ORDER BY id`, (x) => x.workspace_id === p.id)) {
      const u = await repo.getUser(m.user_id)
      if (u) members.push({ user_id: u.id, name: u.name, email: u.email, role: m.role, joined_at: m.created_at })
    }
    const invites = (await repo.tenants('workspace_invites', `workspace_id = '${p.id}'`, (i) => i.workspace_id === p.id)).map((i) => ({ email: i.email, role: i.role, created_at: i.created_at }))
    const counts = []
    for (const [key, label, table] of SCOPED_TABLES) counts.push({ key, label, count: await repo.countIn(table, p.id) })
    list.push({ id: p.id, name: p.name, description: p.description, currency: p.currency, created_at: p.created_at, members, invites, counts })
  }
  const body: AdminOrganizationDetail = { id: o.id, name: o.name, created_at: o.created_at, owner: await ownerView(repo, o.owner_id), workspaces: list }
  return c.json(body)
})
