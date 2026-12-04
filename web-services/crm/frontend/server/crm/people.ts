// The people of a workspace (CRM-10): departments, positions and what every member costs: the routes of the backend's services/people.rs, the same JSON.
// Everybody in the workspace sees departments, positions and who holds which; only the owner and the admins see money (null for a plain member).
import { Hono } from 'hono'
import { DepartmentInput, MemberInput, PositionInput, type Department, type MemberDetail, type Position } from '../../shared/schemas'
import type { Env } from '../app'
import { handleOf } from '../db/repo'
import type { DepartmentRow, MemberRow, PositionRow } from '../db/store'
import { body, fail, trim, type C } from './util'
import { canManage, inviteRole, isRole, memberOf, notManager, scopeOf, teamOf } from './workspaces'

export const people = new Hono<Env>()

/** The cost of an hour in minor units: the salary over the hours of a month, rounded down. */
export const hourCost = (salary: number, hours: number) => (hours > 0 ? Math.floor(salary / hours) : 0)

const nameOf = (v: string, what: string): string | { error: string } => {
  const name = trim(v)
  if (!name) return { error: `${what} name is required` }
  if (name.length > 80) return { error: `${what} name must be no longer than 80 characters` }
  return name
}

const pid = (c: C) => scopeOf(c).workspace.id
const departmentsOf = (c: C) => c.var.repo.tenants('departments', `workspace_id = '${pid(c)}' ORDER BY id`, (d) => d.workspace_id === pid(c))
const positionsOf = (c: C) => c.var.repo.tenants('positions', `workspace_id = '${pid(c)}' ORDER BY id`, (p) => p.workspace_id === pid(c))
const membersOf = (c: C) => c.var.repo.tenants('workspace_members', `workspace_id = '${pid(c)}' ORDER BY id`, (m) => m.workspace_id === pid(c))

/** The people part of a member (`member_fields`). */
export async function memberFields(c: C, m: MemberRow) {
  const pos = m.position_id ? (await c.var.repo.tenants('positions', `id = '${m.position_id}'`, (p) => p.id === m.position_id))[0] : undefined
  const dep = pos ? (await c.var.repo.tenants('departments', `id = '${pos.department_id}'`, (d) => d.id === pos.department_id))[0] : undefined
  const money = canManage(scopeOf(c))
  return {
    position_id: pos?.id ?? null, position: pos?.name ?? null, department_id: dep?.id ?? null, department: dep?.name ?? null, hours_per_month: m.hours_per_month ?? 165,
    salary_minor: money ? (m.salary_minor ?? 0) : null, hour_cost_minor: money ? hourCost(m.salary_minor ?? 0, m.hours_per_month ?? 165) : null,
  }
}

const positionView = (p: PositionRow, members: number, money: boolean): Position => ({ id: p.id, department_id: p.department_id, name: p.name, members, default_salary_minor: money ? p.default_salary_minor : null })

async function departmentsView(c: C): Promise<Department[]> {
  const held = new Map<string, { n: number; pay: number }>()
  for (const m of await membersOf(c)) if (m.position_id) {
    const h = held.get(m.position_id) ?? { n: 0, pay: 0 }
    h.n++
    h.pay += m.salary_minor ?? 0
    held.set(m.position_id, h)
  }
  const poss = await positionsOf(c)
  const money = canManage(scopeOf(c))
  return (await departmentsOf(c)).map((d) => {
    const mine = poss.filter((p) => p.department_id === d.id)
    const n = mine.reduce((a, p) => a + (held.get(p.id)?.n ?? 0), 0)
    const pay = mine.reduce((a, p) => a + (held.get(p.id)?.pay ?? 0), 0)
    return { id: d.id, name: d.name, created_at: d.created_at, members: n, payroll_minor: money ? pay : null, positions: mine.map((p) => positionView(p, held.get(p.id)?.n ?? 0, money)) }
  })
}

const departmentOf = async (c: C, id: string): Promise<DepartmentRow | undefined> => (await departmentsOf(c)).find((d) => d.id === id)
const positionOf = async (c: C, id: string): Promise<PositionRow | undefined> => (await positionsOf(c)).find((p) => p.id === id)
const departmentTaken = async (c: C, name: string, except?: string) => (await departmentsOf(c)).some((d) => d.name.toLowerCase() === name.toLowerCase() && d.id !== except)

people.get('/team/departments', async (c) => c.json(await departmentsView(c)))

people.post('/team/departments', body(DepartmentInput), async (c) => {
  if (!canManage(scopeOf(c))) return notManager(c)
  const name = nameOf(c.req.valid('json').name, 'Department')
  if (typeof name !== 'string') return fail(c, 400, name.error)
  if (await departmentTaken(c, name)) return fail(c, 409, 'There is already a department with this name')
  const d = await c.var.repo.tenantInsert('departments', 'department', { workspace_id: pid(c), name, created_at: new Date().toISOString() })
  return c.json({ id: d.id, name: d.name, created_at: d.created_at, members: 0, payroll_minor: 0, positions: [] } satisfies Department, 201)
})

people.put('/team/departments/:id', body(DepartmentInput), async (c) => {
  if (!canManage(scopeOf(c))) return notManager(c)
  const d = await departmentOf(c, c.req.param('id'))
  if (!d) return fail(c, 404, 'Department not found')
  const name = nameOf(c.req.valid('json').name, 'Department')
  if (typeof name !== 'string') return fail(c, 400, name.error)
  if (await departmentTaken(c, name, d.id)) return fail(c, 409, 'There is already a department with this name')
  await c.var.repo.tenantUpdate('departments', d.id, { name })
  return c.json(await departmentsView(c))
})

/** Removes positions (their people stay without one, ON DELETE SET NULL). */
async function dropPositions(c: C, ids: string[]) {
  for (const m of await membersOf(c)) if (m.position_id && ids.includes(m.position_id)) await c.var.repo.tenantUpdate('workspace_members', m.id, { position_id: null })
  for (const id of ids) await c.var.repo.tenantRemove('positions', id)
}

people.delete('/team/departments/:id', async (c) => {
  if (!canManage(scopeOf(c))) return notManager(c)
  const d = await departmentOf(c, c.req.param('id'))
  if (!d) return fail(c, 404, 'Department not found')
  await dropPositions(c, (await positionsOf(c)).filter((p) => p.department_id === d.id).map((p) => p.id))
  await c.var.repo.tenantRemove('departments', d.id)
  return c.body(null, 204)
})

type PositionBody = { department_id: string; name: string; default_salary_minor?: number | null }
async function checkPosition(c: C, input: PositionBody, except?: string): Promise<{ department: DepartmentRow; name: string; salary: number } | Response> {
  const department = await departmentOf(c, input.department_id)
  if (!department) return fail(c, 404, 'Department not found')
  const name = nameOf(input.name, 'Position')
  if (typeof name !== 'string') return fail(c, 400, name.error)
  const salary = input.default_salary_minor ?? 0
  if (salary < 0) return fail(c, 400, 'Salary cannot be negative')
  if ((await positionsOf(c)).some((p) => p.department_id === department.id && p.name.toLowerCase() === name.toLowerCase() && p.id !== except)) return fail(c, 409, 'There is already a position with this name in the department')
  return { department, name, salary }
}

people.post('/team/positions', body(PositionInput), async (c) => {
  if (!canManage(scopeOf(c))) return notManager(c)
  const ok = await checkPosition(c, c.req.valid('json'))
  if (ok instanceof Response) return ok
  const p = await c.var.repo.tenantInsert('positions', 'position', { workspace_id: pid(c), department_id: ok.department.id, name: ok.name, default_salary_minor: ok.salary, created_at: new Date().toISOString() })
  return c.json(positionView(p, 0, true), 201)
})

people.put('/team/positions/:id', body(PositionInput), async (c) => {
  if (!canManage(scopeOf(c))) return notManager(c)
  const p = await positionOf(c, c.req.param('id'))
  if (!p) return fail(c, 404, 'Position not found')
  const ok = await checkPosition(c, c.req.valid('json'), p.id)
  if (ok instanceof Response) return ok
  await c.var.repo.tenantUpdate('positions', p.id, { department_id: ok.department.id, name: ok.name, default_salary_minor: ok.salary })
  return c.json(await departmentsView(c))
})

people.delete('/team/positions/:id', async (c) => {
  if (!canManage(scopeOf(c))) return notManager(c)
  const p = await positionOf(c, c.req.param('id'))
  if (!p) return fail(c, 404, 'Position not found')
  await dropPositions(c, [p.id])
  return c.body(null, 204)
})

/** GET /team/members/{id}: one member with their open tasks (the assignee is their name, e-mail or handle). */
people.get('/team/members/:id', async (c) => {
  const s = scopeOf(c)
  const m = await memberOf(c, c.req.param('id'))
  if (!m) return fail(c, 404, 'Member not found')
  const u = await c.var.repo.getUser(m.user_id)
  if (!u) return fail(c, 404, 'Member not found')
  const handle = handleOf(u)
  const names = [u.name, u.email, handle, `@${handle}`].map((x) => x.toLowerCase())
  const open = (await c.var.repo.all('tasks')).filter((t) => t.status !== 'done' && names.includes(trim(t.assignee ?? '').toLowerCase())).length
  const view: MemberDetail = { id: m.id, user_id: u.id, name: u.name, email: u.email, handle, role: m.role, joined_at: m.created_at, me: u.id === s.user.id, ...(await memberFields(c, m)), open_tasks: open, can_manage: canManage(s) }
  return c.json(view)
})

/** PATCH /team/members/{id}: role, position, salary and hours, what is given (`update_member`). Answers the team. */
people.patch('/team/members/:id', body(MemberInput), async (c) => {
  if (!canManage(scopeOf(c))) return notManager(c)
  const m = await memberOf(c, c.req.param('id'))
  if (!m) return fail(c, 404, 'Member not found')
  const input = c.req.valid('json')
  if (input.salary_minor != null && input.salary_minor < 0) return fail(c, 400, 'Salary cannot be negative')
  if (input.hours_per_month != null && (input.hours_per_month < 1 || input.hours_per_month > 744)) return fail(c, 400, 'Hours a month must be between 1 and 744')
  const set: Partial<MemberRow> = {}
  if (input.role != null) {
    if (m.role === 'owner') {
      if (trim(input.role).toLowerCase() !== 'owner') return fail(c, 400, 'The owner keeps the role')
    } else {
      const role = inviteRole(input.role)
      if (!isRole(role)) return fail(c, 400, role)
      set.role = role
    }
  }
  if (input.position_id != null) {
    if (!trim(input.position_id)) set.position_id = null
    else {
      const p = await positionOf(c, input.position_id)
      if (!p) return fail(c, 404, 'Position not found')
      if (input.salary_minor == null && !(m.salary_minor ?? 0)) set.salary_minor = p.default_salary_minor
      set.position_id = p.id
    }
  }
  if (input.salary_minor != null) set.salary_minor = input.salary_minor
  if (input.hours_per_month != null) set.hours_per_month = input.hours_per_month
  await c.var.repo.tenantUpdate('workspace_members', m.id, set)
  return c.json(await teamOf(c))
})
