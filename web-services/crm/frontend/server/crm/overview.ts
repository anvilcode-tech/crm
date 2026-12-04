// Who is signed in, the numbers of the first screen, the record counts of the admin page and the analytics (legacy: crm/stats, crm/analytics).
import { Hono } from 'hono'
import { LEAD_STAGES, type Count, type Distribution, type Me, type Overview, type Stats, type TaskAnalytics } from '../../shared/schemas'
import type { Env } from '../app'
import { canManage, handleOf } from '../db/repo'
import { me } from './util'

export const overview = new Hono<Env>()

const CLOSED = new Set(['won', 'lost', 'done', 'completed', 'closed', 'resolved', 'converted'])
/** The order statuses counted as open on the first screen. */
const OPEN_ORDERS = new Set(['new', 'confirmed', 'paid', 'shipped'])
const isOpen = (status: string) => !CLOSED.has(status.trim().toLowerCase())

/** The values counted by label, the labels sorted alphabetically; an empty value is `Unspecified`. */
function countValues(values: string[]): Count[] {
  const counts = new Map<string, number>()
  for (const v of values) {
    const label = v.trim() ? v.trim() : 'Unspecified'
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([label, count]) => ({ label, count }))
}

overview.get('/me', (c) => {
  const u = me(c)
  const body: Me = { id: u.id, name: u.name, email: u.email, handle: handleOf(u), roles: u.roleNames, can_manage: canManage(u), locale: u.locale }
  return c.json(body)
})

overview.get('/overview', async (c) => {
  const { repo } = c.var
  const [leads, tasks, tickets, contacts, customers, orders] = [await repo.all('leads'), await repo.all('tasks'), await repo.all('tickets'), await repo.count('contacts'), await repo.count('customers'), await repo.all('orders')]
  const byStage = LEAD_STAGES.map((s) => ({ label: s as string, count: leads.filter((l) => l.status === s).length })).filter((x) => x.count > 0)
  const body: Overview = {
    open_leads: leads.filter((l) => isOpen(l.status)).length,
    open_tasks: tasks.filter((t) => isOpen(t.status)).length,
    contacts,
    customers,
    open_orders: orders.filter((o) => OPEN_ORDERS.has(o.status)).length,
    open_tickets: tickets.filter((t) => isOpen(t.status)).length,
    leads_by_status: byStage,
    recent_tasks: tasks.slice(-6).reverse().map((t) => ({ id: t.id, title: t.title, status: t.status })),
  }
  return c.json(body)
})

/** `(key, label, table, cabinet path)` of every collection counted on the admin page. */
const COLLECTIONS = [
  ['leads', 'Leads', 'leads', '/app/leads'],
  ['contacts', 'Contacts', 'contacts', '/app/contacts'],
  ['customers', 'Customers', 'customers', '/app/customers'],
  ['orders', 'Orders', 'orders', '/app/orders'],
  ['sellers', 'Sellers', 'sellers', '/app/sellers'],
  ['finance', 'Finance entries', 'finance_entries', '/app/finance'],
  ['tasks', 'Tasks', 'tasks', '/app/tasks'],
  ['products', 'Products', 'products', '/app/inventory'],
  ['price_books', 'Price books', 'price_books', '/app/price-books'],
  ['quotes', 'Quotes', 'quotes', '/app/quotes'],
  ['documents', 'Documents', 'documents', '/app/documents'],
  ['tickets', 'Support tickets', 'tickets', '/app/support'],
  ['rules', 'Automation rules', 'rules', '/app/automation'],
  ['articles', 'Wiki articles', 'articles', '/app/wiki'],
  ['comments', 'Comments', 'comments', '/app/comments'],
  ['projects', 'Projects', 'projects', '/app/projects'],
] as const

overview.get('/stats', async (c) => {
  const collections = []
  for (const [key, label, table, path] of COLLECTIONS) collections.push({ key, label, path, count: await c.var.repo.count(table) })
  const body: Stats = { collections, total: collections.reduce((s, x) => s + x.count, 0) }
  return c.json(body)
})

overview.get('/analytics/pipeline', async (c) => {
  const leads = await c.var.repo.all('leads')
  const body: Distribution = { total: leads.length, counts: countValues(leads.map((l) => l.status)) }
  return c.json(body)
})

overview.get('/analytics/tasks', async (c) => {
  const tasks = await c.var.repo.all('tasks')
  const body: TaskAnalytics = { total: tasks.length, by_status: countValues(tasks.map((t) => t.status)), by_priority: countValues(tasks.map((t) => t.priority)) }
  return c.json(body)
})
