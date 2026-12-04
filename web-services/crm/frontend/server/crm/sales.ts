// Customers (the former accounts) with their contacts, sellers, orders and finance of a workspace (backend/src/services/customers.rs and sales.rs). Money is kept in minor
// units in the currency of the workspace; an order that becomes paid (or later) books its income once (a finance entry linked to the order); a seller's revenue counts its
// paid orders (paid, shipped, completed) and the commission is its percent of that revenue, rounded down.
import { Hono } from 'hono'
import {
  CustomerContactInput, CustomerInput, EntryInput, FINANCE_KINDS, ORDER_STATUSES, OrderInput, OrderStatusInput, PAID_STATUSES, SellerInput,
  type FinanceEntry, type FinanceKind, type FinanceSummary, type Order, type OrderItem, type OrderStatus, type Seller,
} from '../../shared/schemas'
import type { Env } from '../app'
import { nowIso, type Out } from '../db/repo'
import type { OrderRow, SellerRow } from '../db/store'
import { scopeOf } from './workspaces'
import { body, fail, notFound, orNull, trim, validEmail, type C } from './util'

export const customers = new Hono<Env>()
export const sellers = new Hono<Env>()
export const orders = new Hono<Env>()
export const finance = new Hono<Env>()

/** Rust's `f64::round`: halves away from zero. */
const round = (x: number) => Math.sign(x) * Math.round(Math.abs(x))
/** The minor units of a price (12.345 -> 1235). */
export const minor = (price: number) => round(price * 100)
/** The commission of a revenue, rounded down to the minor unit. */
export const commission = (revenueMinor: number, percent: number) => Math.floor((revenueMinor * percent) / 100)
const isPaid = (status: string) => (PAID_STATUSES as readonly string[]).includes(status)
/** The insertion order of an id (`order_12` -> 12): the bigserial order of the backend. */
const seq = (id: string) => Number(id.slice(id.lastIndexOf('_') + 1))
const todayUtc = () => new Date().toISOString().slice(0, 10)

/** `YYYY-MM-DD` (chrono's `%Y-%m-%d`: one or two digits of month and day), normalized, or null. */
function ymd(v: string): string | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v.trim())
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
/** The date of a body: today when empty, else a real `YYYY-MM-DD`. */
const dateOf = (v: string | null | undefined): string | { error: string } => {
  const s = orNull(v)
  if (!s) return todayUtc()
  return ymd(s) ?? { error: 'Date must be YYYY-MM-DD' }
}

// --- customers and their contacts ------------------------------------------------------------------------------------------------------------
function customerFields(input: { name: string; industry?: string | null; website?: string | null; phone?: string | null; email?: string | null; notes?: string | null }) {
  const name = trim(input.name)
  if (!name) return 'Customer name is required'
  const email = trim(input.email)
  if (email && !validEmail(email)) return 'A valid email address is required'
  return { name, industry: trim(input.industry), website: trim(input.website), phone: trim(input.phone), email, notes: trim(input.notes) }
}

customers.get('/', async (c) => c.json(await c.var.repo.all('customers')))

customers.post('/', body(CustomerInput), async (c) => {
  const f = customerFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  return c.json(await c.var.repo.insert('customers', 'customer', f), 201)
})

customers.get('/:id', async (c) => {
  const row = await c.var.repo.get('customers', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Customer')
})

customers.put('/:id', body(CustomerInput), async (c) => {
  const f = customerFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('customers', c.req.param('id'), f)
  return row ? c.json(row) : notFound(c, 'Customer')
})

/** Deletes the customer; its people go with it, its orders stay without a customer. */
customers.delete('/:id', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('customers', id))) return notFound(c, 'Customer')
  await c.var.repo.removeWhere('customer_contacts', 'customer_id', id)
  await c.var.repo.unlink('orders', 'customer_id', id)
  await c.var.repo.unlink('projects', 'customer_id', id)
  await c.var.repo.remove('customers', id)
  return c.body(null, 204)
})

customers.get('/:id/contacts', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('customers', id))) return notFound(c, 'Customer')
  return c.json(await c.var.repo.where('customer_contacts', 'customer_id', id))
})

customers.post('/:id/contacts', body(CustomerContactInput), async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('customers', id))) return notFound(c, 'Customer')
  const input = c.req.valid('json')
  const name = trim(input.name)
  if (!name) return fail(c, 400, 'Contact name is required')
  const email = trim(input.email)
  if (!validEmail(email)) return fail(c, 400, 'A valid email address is required')
  return c.json(await c.var.repo.insert('customer_contacts', 'cc', { customer_id: id, name, email, title: trim(input.title), phone: trim(input.phone) }), 201)
})

customers.delete('/:id/contacts/:contactId', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('customers', id))) return notFound(c, 'Customer')
  const contact = await c.var.repo.get('customer_contacts', c.req.param('contactId'))
  if (!contact || contact.customer_id !== id) return notFound(c, 'Customer contact')
  await c.var.repo.remove('customer_contacts', contact.id)
  return c.body(null, 204)
})

/** The orders of one customer (the customer page), newest first. */
customers.get('/:id/orders', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('customers', id))) return notFound(c, 'Customer')
  return c.json(await orderViews(c, (await c.var.repo.where('orders', 'customer_id', id)).sort((a, b) => seq(b.id) - seq(a.id))))
})

// --- sellers -------------------------------------------------------------------------------------------------------------------------------------
function sellerFields(input: { name: string; email?: string | null; phone?: string | null; commission_percent?: number | null; active?: boolean | null }) {
  const name = trim(input.name)
  if (!name) return 'Name is required'
  const email = trim(input.email)
  if (email && !validEmail(email)) return 'A valid email address is required'
  const pct = input.commission_percent ?? 0
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return 'Commission must be between 0 and 100'
  return { name, email, phone: trim(input.phone), commission_percent: pct, active: input.active ?? true }
}

/** The order count and the paid revenue of every seller of the workspace. */
async function sellerStats(c: C): Promise<Map<string, [number, number]>> {
  const map = new Map<string, [number, number]>()
  for (const o of await c.var.repo.all('orders')) {
    if (!o.seller_id) continue
    const e = map.get(o.seller_id) ?? [0, 0]
    e[0] += 1
    if (isPaid(o.status)) e[1] += o.total_minor
    map.set(o.seller_id, e)
  }
  return map
}

function sellerView(s: Out<'sellers'>, stats: Map<string, [number, number]>): Seller {
  const [n, revenue] = stats.get(s.id) ?? [0, 0]
  return { ...(s as SellerRow), orders: n, revenue_minor: revenue, commission_minor: commission(revenue, s.commission_percent) }
}

sellers.get('/', async (c) => {
  const stats = await sellerStats(c)
  return c.json((await c.var.repo.all('sellers')).map((s) => sellerView(s, stats)))
})

sellers.post('/', body(SellerInput), async (c) => {
  const f = sellerFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  return c.json(sellerView(await c.var.repo.insert('sellers', 'seller', f), new Map()), 201)
})

sellers.get('/:id', async (c) => {
  const row = await c.var.repo.get('sellers', c.req.param('id'))
  return row ? c.json(sellerView(row, await sellerStats(c))) : notFound(c, 'Seller')
})

sellers.put('/:id', body(SellerInput), async (c) => {
  const f = sellerFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('sellers', c.req.param('id'), f)
  return row ? c.json(sellerView(row, await sellerStats(c))) : notFound(c, 'Seller')
})

/** Deletes the seller; its orders stay without a seller. */
sellers.delete('/:id', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('sellers', id))) return notFound(c, 'Seller')
  await c.var.repo.unlink('orders', 'seller_id', id)
  await c.var.repo.remove('sellers', id)
  return c.body(null, 204)
})

// --- orders --------------------------------------------------------------------------------------------------------------------------------------
type ItemInput = { product_id?: string | null; name: string; quantity: number; unit_price: number }

/** Checks the lines and returns them (trimmed) with the total in minor units. */
export function checkItems(items: ItemInput[]): { items: OrderItem[]; total: number } | string {
  if (!items.length) return 'An order needs at least one item'
  let total = 0
  const out: OrderItem[] = []
  for (const it of items) {
    const name = trim(it.name)
    if (!name) return 'Every item needs a name'
    if (it.quantity < 1) return 'Quantity must be at least 1'
    if (!Number.isFinite(it.unit_price) || it.unit_price < 0) return 'Price must be a nonnegative number'
    total += minor(it.unit_price) * it.quantity
    out.push({ product_id: orNull(it.product_id), name, quantity: it.quantity, unit_price: it.unit_price })
  }
  return { items: out, total }
}

function orderStatus(s: string | null | undefined): OrderStatus | { error: string } {
  const v = trim(s).toLowerCase() || 'new'
  return (ORDER_STATUSES as readonly string[]).includes(v) ? (v as OrderStatus) : { error: `Status must be one of: ${ORDER_STATUSES.join(', ')}` }
}

/** The names of the customers and the sellers of the workspace, for the answers. */
async function orderViews(c: C, rows: Out<'orders'>[]): Promise<Order[]> {
  const cs = new Map((await c.var.repo.all('customers')).map((x) => [x.id, x.name]))
  const ss = new Map((await c.var.repo.all('sellers')).map((x) => [x.id, x.name]))
  return rows.map((o) => ({ ...(o as OrderRow), customer_name: o.customer_id ? (cs.get(o.customer_id) ?? null) : null, seller_name: o.seller_id ? (ss.get(o.seller_id) ?? null) : null }))
}
const orderView = async (c: C, row: Out<'orders'>) => (await orderViews(c, [row]))[0]!

/** The next number of the workspace: `ORD-0001`, `ORD-0002`, ... */
async function nextNumber(c: C): Promise<string> {
  const all = await c.var.repo.all('orders')
  const taken = new Set(all.map((o) => o.number))
  for (let n = all.length + 1; ; n++) {
    const number = `ORD-${String(n).padStart(4, '0')}`
    if (!taken.has(number)) return number
  }
}

/** Books the income of a paid order once. */
async function bookIncome(c: C, o: Out<'orders'>): Promise<void> {
  if (!isPaid(o.status) || o.total_minor <= 0) return
  if ((await c.var.repo.where('finance_entries', 'order_id', o.id)).length) return
  await c.var.repo.insert('finance_entries', 'fe', { kind: 'income', amount_minor: o.total_minor, currency: o.currency, category: 'Sales', note: `Order ${o.number}`, occurred_on: todayUtc(), order_id: o.id })
}

/** Checks a body of POST/PUT in the order of the backend; the fields of the row, or the error answer. */
async function orderFields(c: C, input: OrderBody, existing?: string) {
  const checked = checkItems(input.items)
  if (typeof checked === 'string') return fail(c, 400, checked)
  for (const it of checked.items) if (it.product_id && !(await c.var.repo.get('products', it.product_id))) return notFound(c, 'Product')
  const status = orderStatus(input.status)
  if (typeof status !== 'string') return fail(c, 400, status.error)
  if (existing !== undefined && !(await c.var.repo.get('orders', existing))) return notFound(c, 'Order')
  const customerId = orNull(input.customer_id)
  if (customerId && !(await c.var.repo.get('customers', customerId))) return notFound(c, 'Customer')
  const sellerId = orNull(input.seller_id)
  if (sellerId && !(await c.var.repo.get('sellers', sellerId))) return notFound(c, 'Seller')
  const on = dateOf(input.ordered_on)
  if (typeof on !== 'string') return fail(c, 400, on.error)
  return { items: checked.items, total_minor: checked.total, status, customer_id: customerId, seller_id: sellerId, ordered_on: on, notes: trim(input.notes) }
}
type OrderBody = { customer_id?: string | null; seller_id?: string | null; status?: string | null; items: ItemInput[]; ordered_on?: string | null; notes?: string | null }

orders.get('/', async (c) => c.json(await orderViews(c, (await c.var.repo.all('orders')).sort((a, b) => seq(b.id) - seq(a.id)))))

orders.post('/', body(OrderInput), async (c) => {
  const f = await orderFields(c, c.req.valid('json'))
  if (f instanceof Response) return f
  const row = await c.var.repo.insert('orders', 'order', { ...f, number: await nextNumber(c), currency: scopeOf(c).workspace.currency, created_at: nowIso() })
  await bookIncome(c, row)
  return c.json(await orderView(c, row), 201)
})

orders.get('/:id', async (c) => {
  const row = await c.var.repo.get('orders', c.req.param('id'))
  return row ? c.json(await orderView(c, row)) : notFound(c, 'Order')
})

orders.put('/:id', body(OrderInput), async (c) => {
  const id = c.req.param('id')
  const f = await orderFields(c, c.req.valid('json'), id)
  if (f instanceof Response) return f
  const row = (await c.var.repo.update('orders', id, f))!
  await bookIncome(c, row)
  return c.json(await orderView(c, row))
})

/** PATCH /orders/{id}: the status. */
orders.patch('/:id', body(OrderStatusInput), async (c) => {
  const status = orderStatus(c.req.valid('json').status)
  if (typeof status !== 'string') return fail(c, 400, status.error)
  const row = await c.var.repo.update('orders', c.req.param('id'), { status })
  if (!row) return notFound(c, 'Order')
  await bookIncome(c, row)
  return c.json(await orderView(c, row))
})

/** Deletes the order; its finance entries stay (without the link). */
orders.delete('/:id', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('orders', id))) return notFound(c, 'Order')
  await c.var.repo.unlink('finance_entries', 'order_id', id)
  await c.var.repo.remove('orders', id)
  return c.body(null, 204)
})

// --- finance -------------------------------------------------------------------------------------------------------------------------------------
function entryFields(input: { kind: string; amount: number; category?: string | null; note?: string | null; occurred_on?: string | null }) {
  const kind = trim(input.kind).toLowerCase()
  if (!(FINANCE_KINDS as readonly string[]).includes(kind)) return 'Kind must be one of: income, expense'
  if (!Number.isFinite(input.amount) || minor(input.amount) <= 0) return 'Amount must be a positive number'
  const on = dateOf(input.occurred_on)
  if (typeof on !== 'string') return on.error
  return { kind: kind as FinanceKind, amount_minor: minor(input.amount), category: trim(input.category), note: trim(input.note), occurred_on: on }
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** The totals of entries: income, expense, balance, by category (kind, then category) and by month (`YYYY-MM`, oldest first). */
export function summary(entries: Pick<FinanceEntry, 'kind' | 'amount_minor' | 'category' | 'occurred_on'>[]): FinanceSummary {
  let income = 0
  let expense = 0
  const cats = new Map<string, { kind: FinanceKind; category: string; amount_minor: number }>()
  const months = new Map<string, { month: string; income_minor: number; expense_minor: number }>()
  for (const e of entries) {
    const month = e.occurred_on.slice(0, 7)
    const m = months.get(month) ?? { month, income_minor: 0, expense_minor: 0 }
    months.set(month, m)
    if (e.kind === 'income') (income += e.amount_minor), (m.income_minor += e.amount_minor)
    else (expense += e.amount_minor), (m.expense_minor += e.amount_minor)
    const category = e.category.trim() ? e.category : 'Other'
    const key = `${e.kind}\u0000${category}`
    const cat = cats.get(key) ?? { kind: e.kind, category, amount_minor: 0 }
    cat.amount_minor += e.amount_minor
    cats.set(key, cat)
  }
  return {
    income_minor: income,
    expense_minor: expense,
    balance_minor: income - expense,
    by_category: [...cats.values()].sort((a, b) => cmp(a.kind, b.kind) || cmp(a.category, b.category)),
    by_month: [...months.values()].sort((a, b) => cmp(a.month, b.month)),
  }
}

/** GET /finance: the entries (newest first: by date, then the newest row) and the summary. */
finance.get('/', async (c) => {
  const rows = (await c.var.repo.all('finance_entries')).sort((a, b) => cmp(b.occurred_on, a.occurred_on) || seq(b.id) - seq(a.id))
  return c.json({ currency: scopeOf(c).workspace.currency, summary: summary(rows), entries: rows })
})

finance.post('/entries', body(EntryInput), async (c) => {
  const f = entryFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  return c.json(await c.var.repo.insert('finance_entries', 'fe', { ...f, currency: scopeOf(c).workspace.currency, order_id: null }), 201)
})

finance.put('/entries/:id', body(EntryInput), async (c) => {
  const f = entryFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('finance_entries', c.req.param('id'), f)
  return row ? c.json(row) : notFound(c, 'Finance entry')
})

finance.delete('/entries/:id', async (c) => ((await c.var.repo.remove('finance_entries', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Finance entry')))
