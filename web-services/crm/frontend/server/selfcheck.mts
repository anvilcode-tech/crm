// A check of the prototype backend without a browser: every route family of /api/crm with the people of the seed, error cases included, and the isolation of the workspaces
// (X-Workspace, invitations, roles) with the money rules of orders, sellers and finance.
//   pnpm dlx tsx --tsconfig server/tsconfig.selfcheck.json server/selfcheck.mts   (prints one line per failed check; exit code 1 when any fails)
import { app } from './app'
import { PASSWORD, PROTO_ADMIN } from '@lab/cast'
import { seed } from './db/seed'
import { store } from './db/store'

seed()
let failed = 0
let total = 0
const check = (ok: unknown, what: string, extra?: unknown) => {
  total++
  if (!ok) {
    failed++
    console.error('FAIL', what, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300))
  }
}

let token = ''
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(method: string, path: string, body?: unknown, as: string | null = token, workspace?: string): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (as) headers.authorization = `Bearer ${as}`
  if (workspace !== undefined) headers['x-workspace'] = workspace
  const res = await app.request(`http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, json: text ? JSON.parse(text) : null }
}
const expect = async (method: string, path: string, body: unknown, status: number, error?: string, as: string | null = token, workspace?: string) => {
  const r = await call(method, path, body, as, workspace)
  check(r.status === status && (error === undefined || r.json?.error === error), `${method} ${path} -> ${status}${error ? ` "${error}"` : ''}`, r)
  return r.json
}

// --- the session -------------------------------------------------------------------------------------------------------------------------
await expect('GET', '/crm/leads', undefined, 401, 'unauthorized', null)
const login = await expect('POST', '/auth/login', { email: 'iron-man@gmail.com', password: PASSWORD }, 200, undefined, null)
token = login.token
const meRow = await expect('GET', '/crm/me', undefined, 200)
check(meRow.handle === 'iron-man' && meRow.can_manage === false && meRow.roles.includes('user'), 'me', meRow)
const signIn = async (email: string, password: string): Promise<string> => (await call('POST', '/auth/login', { email, password }, null)).json.token
const admTok = await signIn(PROTO_ADMIN.email, PROTO_ADMIN.password) // the administrator of the app, in no workspace
const widow = await signIn('black-widow@gmail.com', PASSWORD) // an admin of Demo shop
const tesla = await signIn('nikola-tesla@gmail.com', PASSWORD) // a member of Demo shop and an admin of Wholesale
await expect('POST', '/auth/login', { email: 'user@mail.com', password: 'pass' }, 401, 'unauthorized', null)
check((await call('GET', '/crm/me', undefined, admTok)).json.can_manage === true, 'admin can manage')
check((await call('GET', '/auth/current')).json.email === 'iron-man@gmail.com', 'auth/current')
await expect('PUT', '/auth/preferences', { locale: 'ru' }, 200)
check((await call('GET', '/crm/me')).json.locale === 'ru', 'locale kept')
await expect('PUT', '/auth/preferences', { locale: 'xx' }, 422)

// --- overview, stats, analytics ------------------------------------------------------------------------------------------------------------
const ov = await expect('GET', '/crm/overview', undefined, 200)
check(ov.contacts === 1000 && ov.customers === 8 && ov.open_orders === 8 && ov.open_leads === 8 && ov.leads_by_status.length === 6 && ov.recent_tasks.length === 6, 'overview', ov)
const stats = await expect('GET', '/crm/stats', undefined, 200)
check(stats.collections.length === 16 && stats.collections[2].key === 'customers' && stats.collections.find((x: { key: string }) => x.key === 'orders').count === 12 && stats.total > 1000, 'stats', stats)
const ap = await expect('GET', '/crm/analytics/pipeline', undefined, 200)
check(ap.total === 12 && ap.counts[0].label === 'Lost', 'analytics pipeline', ap)
const at = await expect('GET', '/crm/analytics/tasks', undefined, 200)
check(at.total === 10 && at.by_status.length === 3, 'analytics tasks')

// --- leads --------------------------------------------------------------------------------------------------------------------------------
let lead = await expect('POST', '/crm/leads', { name: ' Ada ', company: 'Engines', email: 'ada@x.test' }, 201)
check(lead.status === 'New' && lead.qualification_score === 0 && lead.name === 'Ada', 'lead created')
await expect('POST', '/crm/leads', { name: '', company: 'E', email: 'a@b' }, 400, 'Name is required')
await expect('POST', '/crm/leads', { name: 'A', company: '', email: 'a@b' }, 400, 'Company is required')
await expect('POST', '/crm/leads', { name: 'A', company: 'E', email: 'nope' }, 400, 'A valid email address is required')
await expect('POST', '/crm/leads', { name: 'A' }, 422, 'invalid body')
await expect('PATCH', `/crm/leads/${lead.id}`, { status: 'Won', qualification_score: 90 }, 400, 'A reason is required for Won or Lost leads')
await expect('PATCH', `/crm/leads/${lead.id}`, { status: 'Bogus', qualification_score: 90 }, 400, 'Status must be one of: New, Qualified, Proposal, Negotiation, Won, Lost')
await expect('PATCH', `/crm/leads/${lead.id}`, { status: 'New', qualification_score: 101 }, 400, 'Qualification score must be between 0 and 100')
lead = await expect('PATCH', `/crm/leads/${lead.id}`, { status: 'Won', qualification_score: 100, outcome_reason: ' Signed ' }, 200)
check(lead.outcome_reason === 'Signed', 'reason kept for Won')
lead = await expect('PUT', `/crm/leads/${lead.id}`, { name: 'Ada', company: 'Engines', email: 'ada@x.test', status: 'Qualified', qualification_score: 50, outcome_reason: 'ignored' }, 200)
check(lead.outcome_reason === null, 'reason dropped when open')
await expect('GET', '/crm/leads/nope', undefined, 404, 'Lead not found')
await expect('DELETE', `/crm/leads/${lead.id}`, undefined, 204)
await expect('DELETE', `/crm/leads/${lead.id}`, undefined, 404, 'Lead not found')

// --- contacts -----------------------------------------------------------------------------------------------------------------------------
const page = await expect('GET', '/crm/contacts/search?per_page=20&sort=company&order=desc', undefined, 200)
check(page.items.length === 20 && page.total === 1000 && page.pages === 50 && page.per_page === 20 && page.sort === 'company' && page.order === 'desc' && page.total_all === 1000, 'contacts page', { ...page, items: page.items.length })
const company = page.companies[0].name
const filtered = await call('GET', `/crm/contacts/search?company=${encodeURIComponent(company.toUpperCase())}&per_page=1000`)
check(filtered.json.total === page.companies[0].count && filtered.json.per_page === 100 && filtered.json.companies.length === page.companies.length, 'company filter is case-insensitive, facets ignore it, per_page clamps', filtered.json.total)
check((await call('GET', '/crm/contacts/search?page=9999&per_page=100')).json.page === 10, 'page clamps')
check((await call('GET', '/crm/contacts/search?q=zzzzzz')).json.pages === 1, 'empty result has one page')
check((await call('GET', '/crm/contacts/search?sort=password')).json.sort === 'name', 'unknown sort falls back to name')
const contact = await expect('POST', '/crm/contacts', { name: ' Grace ', email: ' grace@navy.test ', company: ' Navy ' }, 201)
check(contact.name === 'Grace' && contact.company === 'Navy' && contact.title === '', 'contact trimmed')
await expect('POST', '/crm/contacts', { name: 'G', email: 'g@-bad..com' }, 400, 'A valid email address is required')
await expect('POST', '/crm/contacts', { name: ' ', email: 'g@ok.test' }, 400, 'Name is required')
await expect('PUT', `/crm/contacts/${contact.id}`, { name: 'Grace H', email: 'grace@navy.test', title: 'Admiral' }, 200)
await expect('PUT', '/crm/contacts/nope', { name: 'G', email: 'g@ok.test' }, 404, 'Contact not found')
await expect('DELETE', `/crm/contacts/${contact.id}`, undefined, 204)

// --- customers and their contacts -----------------------------------------------------------------------------------------------------------
const cust = await expect('POST', '/crm/customers', { name: ' Engines ', industry: ' Tech ', email: ' ', notes: ' VIP ' }, 201)
check(cust.name === 'Engines' && cust.industry === 'Tech' && cust.phone === '' && cust.email === '' && cust.notes === 'VIP' && !('workspace_id' in cust), 'customer created', cust)
await expect('POST', '/crm/customers', { name: '' }, 400, 'Customer name is required')
await expect('POST', '/crm/customers', { name: 'X', email: 'nope' }, 400, 'A valid email address is required')
await expect('PUT', '/crm/customers/nope', { name: 'X' }, 404, 'Customer not found')
const cc = await expect('POST', `/crm/customers/${cust.id}/contacts`, { name: 'Ada', email: 'ada@engines.test', title: 'CEO' }, 201)
check(cc.customer_id === cust.id && cc.phone === '', 'customer contact created', cc)
await expect('POST', `/crm/customers/${cust.id}/contacts`, { name: '', email: 'a@b.test' }, 400, 'Contact name is required')
await expect('POST', `/crm/customers/${cust.id}/contacts`, { name: 'A', email: 'nope' }, 400, 'A valid email address is required')
await expect('POST', '/crm/customers/nope/contacts', { name: 'A', email: 'a@b.test' }, 404, 'Customer not found')
check((await call('GET', `/crm/customers/${cust.id}/contacts`)).json.length === 1, 'customer contacts listed')
await expect('DELETE', `/crm/customers/${store.tables.customers.find((x) => x.name === 'Hooli')!.id}/contacts/${cc.id}`, undefined, 404, 'Customer contact not found')
await expect('DELETE', `/crm/customers/${cust.id}/contacts/${cc.id}`, undefined, 204)
await call('POST', `/crm/customers/${cust.id}/contacts`, { name: 'Bo', email: 'bo@engines.test' })
await expect('DELETE', `/crm/customers/${cust.id}`, undefined, 204)
check(store.tables.customer_contacts.every((c) => c.customer_id !== cust.id), 'customer contacts cascade')
await expect('GET', `/crm/customers/${cust.id}`, undefined, 404, 'Customer not found')
check((await call('GET', '/crm/customers')).json.length === 8, 'the demo shop has 8 customers')

// --- tasks, time, reminders ----------------------------------------------------------------------------------------------------------------
const task = await expect('POST', '/crm/tasks', { title: ' Call ', priority: 'HIGH', description: ' x ', due_date: '2030-01-02', assignee: ' Sam ' }, 201)
check(task.status === 'todo' && task.priority === 'high' && task.title === 'Call' && task.assignee === 'Sam', 'task created', task)
await expect('POST', '/crm/tasks', { title: '', priority: 'low' }, 400, 'Title is required')
await expect('POST', '/crm/tasks', { title: 'T', priority: 'urgent' }, 400, 'Priority must be one of: low, medium, high')
await expect('POST', '/crm/tasks', { title: 'T', priority: 'low', due_date: '02/01/2030' }, 400, 'Due date must be YYYY-MM-DD')
await expect('PATCH', `/crm/tasks/${task.id}`, { status: 'weird' }, 400, 'Status must be one of: todo, in_progress, done')
check((await call('PATCH', `/crm/tasks/${task.id}`, { status: 'in_progress' })).json.status === 'in_progress', 'task status patched')
const replaced = await expect('PUT', `/crm/tasks/${task.id}`, { title: 'Call 2', priority: 'low', status: 'done', due_date: '  ' }, 200)
check(replaced.due_date === null && replaced.status === 'done', 'task replaced')
await expect('GET', '/crm/tasks/nope', undefined, 404, 'Task not found')
await expect('POST', `/crm/tasks/${task.id}/time-tracking/stop`, undefined, 404, 'No running timer for this task')
const t1 = await expect('POST', `/crm/tasks/${task.id}/time-tracking/start`, undefined, 200)
const t2 = await expect('POST', `/crm/tasks/${task.id}/time-tracking/start`, undefined, 200)
check(t1.id === t2.id && t1.stopped_at === null, 'start is idempotent')
const t3 = await expect('POST', `/crm/tasks/${task.id}/time-tracking/stop`, undefined, 200)
check(t3.id === t1.id && t3.stopped_at !== null && t3.duration_seconds >= 0, 'stopped')
check((await call('GET', `/crm/tasks/${task.id}/time-tracking`)).json.length === 1, 'entries listed')
const rem = await expect('POST', `/crm/tasks/${task.id}/reminders`, { message: ' Follow up ' }, 201)
check(rem.message === 'Follow up' && rem.dismissed_at === null, 'reminder created')
await expect('POST', `/crm/tasks/${task.id}/reminders`, { message: ' ' }, 400, 'Reminder message is required')
await expect('POST', `/crm/tasks/${task.id}/reminders/${rem.id}/dismiss`, undefined, 200)
await expect('POST', `/crm/tasks/${task.id}/reminders/nope/dismiss`, undefined, 404, 'Reminder not found')
check((await call('GET', `/crm/tasks/${task.id}/reminders`)).json.length === 0, 'dismissed reminders are not listed')
await expect('DELETE', `/crm/tasks/${task.id}`, undefined, 204)
check(store.tables.time_entries.every((e) => e.task_id !== task.id), 'task delete cascades')

// --- products and price books ----------------------------------------------------------------------------------------------------------------
const prod = await expect('POST', '/crm/products', { name: ' Mug ', sku: ' M-1 ', description: ' d ', price: 12.5, stock_status: 'IN_STOCK' }, 201)
check(prod.name === 'Mug' && prod.stock_status === 'in_stock', 'product created')
await expect('POST', '/crm/products', { name: 'x', sku: '', description: '', price: 1, stock_status: 'in_stock' }, 400, 'SKU is required')
await expect('POST', '/crm/products', { name: 'x', sku: 'x', description: '', price: -1, stock_status: 'in_stock' }, 400, 'Price must be a nonnegative number')
await expect('POST', '/crm/products', { name: 'x', sku: 'x', description: '', price: 1, stock_status: 'gone' }, 400, 'Stock status must be one of: in_stock, low_stock, out_of_stock')
await expect('DELETE', `/crm/products/${prod.id}`, undefined, 204)
await expect('GET', `/crm/products/${prod.id}`, undefined, 404, 'Product not found')

const tier = (min_quantity: number, unit_price_minor: number) => ({ min_quantity, unit_price_minor })
const book = await expect('POST', '/crm/price-books', {
  name: ' Book ', currency: 'usd',
  entries: [
    { product_id: 'b', sku: 'B', name: 'Bee', tiers: [tier(1, 1000), tier(10, 800)] },
    { product_id: 'a', sku: 'A', name: 'Ay', tiers: [tier(1, 500)] },
    { product_id: 'c', sku: 'C', name: 'Sea', tiers: [tier(1, 100)] },
  ],
  bundles: [{ id: 'z', name: 'Z', product_ids: ['a', 'b'], discount_basis_points: 1000 }, { id: 'y', name: 'Y', product_ids: ['b', 'c'], discount_basis_points: 5000 }],
}, 201)
check(book.currency === 'USD' && book.entries[0].product_id === 'a' && book.bundles[0].id === 'y', 'book sorted', book)
const bad = (patch: object) => ({ name: 'B', currency: 'USD', entries: [{ product_id: 'a', sku: 'A', name: 'A', tiers: [tier(1, 1)] }, { product_id: 'b', sku: 'B', name: 'B', tiers: [tier(1, 1)] }], bundles: [], ...patch })
await expect('POST', '/crm/price-books', bad({ name: ' ' }), 400, 'Price book name is required')
await expect('POST', '/crm/price-books', bad({ currency: 'US' }), 400, 'Currency must be a three-letter code')
await expect('POST', '/crm/price-books', bad({ entries: [] }), 400, 'A price book must contain at least one product entry')
await expect('POST', '/crm/price-books', bad({ entries: [{ product_id: 'a', sku: 'A', name: 'A', tiers: [tier(2, 1)] }] }), 400, 'Product a must have a first price tier starting at quantity 1')
await expect('POST', '/crm/price-books', bad({ entries: [{ product_id: 'a', sku: 'A', name: 'A', tiers: [tier(1, 1), tier(1, 2)] }] }), 400, 'Price tiers for product a must have strictly increasing minimum quantities')
await expect('POST', '/crm/price-books', bad({ bundles: [{ id: 'k', name: 'K', product_ids: ['a', 'zz'], discount_basis_points: 1 }] }), 400, 'Bundle k refers to unknown product zz')
await expect('POST', '/crm/price-books', bad({ bundles: [{ id: 'k', name: 'K', product_ids: ['a', 'b'], discount_basis_points: 10001 }] }), 400, 'Bundle k discount cannot exceed 10,000 basis points')
await expect('POST', '/crm/price-books', bad({ entries: [{ product_id: 'a', sku: 'A', name: 'A', tiers: [tier(1, -5)] }] }), 422, 'invalid body')
// 10 b (tier 800), 2 a (500), 3 c (100): bundle y (b+c, 50 %) first: 3 x (800+100) x 50 % = 1350; then z (a+b): 2 x (500+800) x 10 % = 260
const q = await expect('POST', `/crm/price-books/${book.id}/quote`, { quantities: { c: 3, b: 10, a: 2 } }, 200)
check(q.subtotal_minor === 8000 + 1000 + 300 && q.total_discount_minor === 1350 + 260 && q.total_minor === 9300 - 1610 && q.lines.map((l: { product_id: string }) => l.product_id).join() === 'a,b,c' && q.bundle_discounts.map((b: { bundle_id: string }) => b.bundle_id).join() === 'y,z', 'quote math', q)
await expect('POST', `/crm/price-books/${book.id}/quote`, { quantities: {} }, 400, 'A quote must contain at least one product quantity')
await expect('POST', `/crm/price-books/${book.id}/quote`, { quantities: { a: 0 } }, 400, 'Quantity for product a must be positive')
await expect('POST', `/crm/price-books/${book.id}/quote`, { quantities: { q: 1 } }, 400, 'Unknown product id: q')
await expect('POST', `/crm/price-books/${book.id}/quote`, { quantities: { a: -1 } }, 422, 'invalid body')
await expect('POST', '/crm/price-books/nope/quote', { quantities: { a: 1 } }, 404, 'Price book not found')
await expect('PUT', `/crm/price-books/${book.id}`, bad({ name: 'Renamed' }), 200)
await expect('DELETE', `/crm/price-books/${book.id}`, undefined, 204)
await expect('GET', `/crm/price-books/${book.id}`, undefined, 404, 'Price book not found')

// --- quotes and documents -------------------------------------------------------------------------------------------------------------------
const quoteBody = { customer_name: ' Globex ', customer_email: 'hank@globex.test', currency: 'eur', line_items: [{ description: ' Plan ', quantity: 3, unit_price_minor: 1000 }, { description: 'Setup', quantity: 1, unit_price_minor: 500 }] }
const quote = await expect('POST', '/crm/documents/quotes', quoteBody, 201)
check(/^Q-[0-9A-F]{8}$/.test(quote.quote_number) && quote.total_minor === 3500 && quote.status === 'Draft' && quote.currency === 'EUR' && quote.line_items[0].description === 'Plan', 'quote created', quote)
await expect('POST', '/crm/documents/quotes', { ...quoteBody, line_items: [] }, 400, 'A quote must contain between 1 and 100 line items')
await expect('POST', '/crm/documents/quotes', { ...quoteBody, customer_email: 'nope' }, 400, 'A valid customer email address of at most 320 characters is required')
await expect('POST', '/crm/documents/quotes', { ...quoteBody, currency: 'EURO' }, 400, 'Currency must be a three-letter ISO currency code')
await expect('POST', '/crm/documents/quotes', { ...quoteBody, line_items: [{ description: 'x', quantity: 0, unit_price_minor: 1 }] }, 400, 'Line item quantity must be between 1 and 1000000')
await expect('POST', '/crm/documents/quotes', { ...quoteBody, line_items: [{ description: 'x', quantity: 2, unit_price_minor: 9007199254740991 }] }, 400, 'Quote total exceeds the supported amount')
await expect('PATCH', `/crm/documents/quotes/${quote.id}`, { status: 'Bogus' }, 400, 'Status must be one of: Draft, Sent, Accepted, Declined, Expired')
check((await call('PATCH', `/crm/documents/quotes/${quote.id}`, { status: 'Sent' })).json.status === 'Sent', 'quote status patched')
const q2 = await expect('PUT', `/crm/documents/quotes/${quote.id}`, { ...quoteBody, line_items: [{ description: 'One', quantity: 2, unit_price_minor: 250 }], status: 'Accepted' }, 200)
check(q2.quote_number === quote.quote_number && q2.total_minor === 500, 'quote replaced, number kept')
const doc = await expect('POST', '/crm/documents', { quote_id: quote.id, title: ' Agreement ', content: ' text ' }, 201)
check(doc.status === 'Draft' && doc.title === 'Agreement', 'document created')
await expect('POST', '/crm/documents', { quote_id: 'nope', title: 'T', content: 'C' }, 400, 'The linked quote does not exist')
await expect('POST', '/crm/documents', { title: '', content: 'C' }, 400, 'Document title is required and must be at most 200 characters')
await expect('POST', '/crm/documents', { title: 'T', content: '' }, 400, 'Document content is required and must be at most 20000 characters')
await expect('DELETE', `/crm/documents/quotes/${quote.id}`, undefined, 400, 'Delete the documents linked to this quote first')
await expect('PATCH', `/crm/documents/${doc.id}`, { title: 'T', content: 'C', status: 'Nope' }, 400, 'Status must be one of: Draft, Final')
check((await call('PATCH', `/crm/documents/${doc.id}`, { title: 'T2', content: 'C2', status: 'Final' })).json.status === 'Final', 'document updated')
await expect('DELETE', `/crm/documents/${doc.id}`, undefined, 204)
await expect('DELETE', `/crm/documents/quotes/${quote.id}`, undefined, 204)
await expect('GET', `/crm/documents/${doc.id}`, undefined, 404, 'Document not found')
await expect('GET', `/crm/documents/quotes/${quote.id}`, undefined, 404, 'Quote not found')

// --- support ----------------------------------------------------------------------------------------------------------------------------
const ticket = await expect('POST', '/crm/support', { title: ' Broken ', description: ' It fails ', priority: 'High' }, 201)
check(ticket.status === 'open' && ticket.priority === 'high', 'ticket created')
await expect('POST', '/crm/support', { title: 'x'.repeat(121), description: 'd', priority: 'low' }, 400, 'Title must be no longer than 120 characters')
await expect('POST', '/crm/support', { title: 't', description: ' ', priority: 'low' }, 400, 'Description is required')
await expect('PATCH', `/crm/support/${ticket.id}`, { status: 'weird' }, 400, 'Status must be one of: open, in_progress, resolved, closed')
check((await call('PATCH', `/crm/support/${ticket.id}`, { status: 'closed' })).json.status === 'closed', 'ticket status patched')
await expect('PUT', `/crm/support/${ticket.id}`, { title: 'T', description: 'D', priority: 'low', status: 'open' }, 200)
await expect('DELETE', `/crm/support/${ticket.id}`, undefined, 204)
await expect('GET', `/crm/support/${ticket.id}`, undefined, 404, 'Support ticket not found')

// --- automation -------------------------------------------------------------------------------------------------------------------------
const rule = (patch: object = {}) => ({ name: ' Hot ', condition: { field: 'qualification_score', operator: 'greater_than', value: '80' }, action: { kind: 'create_task', value: 'Call' }, ...patch })
const r1 = await expect('POST', '/crm/automation', rule(), 201)
check(r1.enabled === false && r1.name === 'Hot', 'rule created disabled')
await expect('POST', '/crm/automation', rule({ condition: { field: 'lead_status', operator: 'greater_than', value: 'New' } }), 400, 'Lead status supports only equals and not_equals')
await expect('POST', '/crm/automation', rule({ condition: { field: 'lead_status', operator: 'equals', value: 'Nope' } }), 400, 'Lead status must be one of: New, Qualified, Proposal, Negotiation, Won, Lost')
await expect('POST', '/crm/automation', rule({ condition: { field: 'qualification_score', operator: 'equals', value: '101' } }), 400, 'Qualification score must be an integer from 0 to 100')
await expect('POST', '/crm/automation', rule({ action: { kind: 'set_lead_status', value: 'Nope' } }), 400, 'Lead status must be one of: New, Qualified, Proposal, Negotiation, Won, Lost')
await expect('POST', '/crm/automation', rule({ name: ' ' }), 400, 'Rule name is required')
await expect('POST', '/crm/automation', rule({ action: { kind: 'explode', value: 'x' } }), 422, 'invalid body')
check((await call('POST', `/crm/automation/${r1.id}/enable`)).json.enabled === true, 'rule enabled')
const r2 = await expect('PUT', `/crm/automation/${r1.id}`, rule({ name: 'Renamed' }), 200)
check(r2.enabled === true && r2.name === 'Renamed', 'replace keeps enabled')
check((await call('POST', `/crm/automation/${r1.id}/disable`)).json.enabled === false, 'rule disabled')
await expect('POST', '/crm/automation/nope/enable', undefined, 404, 'Automation rule not found')
const names = (await call('GET', '/crm/automation')).json.map((r: { name: string }) => r.name.toLowerCase())
check(names.join() === [...names].sort().join(), 'rules sorted by name')
await expect('DELETE', `/crm/automation/${r1.id}`, undefined, 204)

// --- the team hub -----------------------------------------------------------------------------------------------------------------------
const c1 = await expect('POST', '/crm/team-hub/comments', { entity_type: 'task', entity_id: 't_1', body: 'Hi @black-widow, @black-widow. and @iron-man.' }, 201)
check(c1.author_id === 'iron-man' && c1.author_name === 'Iron Man' && c1.mentions.join() === 'black-widow,iron-man' && /^\d{4}-\d\d-\d\dT.*Z$/.test(c1.created_at), 'comment mentions', c1)
const widowNotes = (await call('GET', '/crm/team-hub/notifications?user_id=black-widow')).json
check(widowNotes.some((n: { comment_id: string }) => n.comment_id === c1.id), 'the mentioned person is notified')
check(!(await call('GET', '/crm/team-hub/notifications')).json.some((n: { comment_id: string }) => n.comment_id === c1.id), 'no notification for the author')
await expect('POST', '/crm/team-hub/comments', { entity_type: 'planet', entity_id: 'x', body: 'b' }, 400, 'Entity type must be workspace, project, task, contact, or deal')
await expect('POST', '/crm/team-hub/comments', { entity_type: 'task', entity_id: 'x', body: ' ' }, 400, 'Comment is required')
await expect('POST', '/crm/team-hub/comments', { entity_type: 'task', entity_id: 'x', body: 'b', author_id: ' ' }, 400, 'Author id is required')
const listed = await call('GET', '/crm/team-hub/comments?entity_type=task&entity_id=t_1')
check(listed.json.length >= 2, 'comments listed', listed)
const note = widowNotes.find((n: { comment_id: string }) => n.comment_id === c1.id)
await expect('PATCH', `/crm/team-hub/notifications/${note.id}`, {}, 404, 'Resource not found') // the owner is Black Widow, the viewer is Iron Man
const read = await expect('PATCH', `/crm/team-hub/notifications/${note.id}`, { user_id: 'black-widow' }, 200)
check(read.read === true, 'notification read')
await expect('GET', '/crm/team-hub/notifications?user_id=', undefined, 400, 'User id is required')
const art = await expect('POST', '/crm/team-hub/wiki', { title: ' Guide ', summary: 'S', body: 'B' }, 201)
check(art.author_id === 'iron-man' && art.title === 'Guide', 'article created')
await expect('POST', '/crm/team-hub/wiki', { title: '', summary: 'S', body: 'B' }, 400, 'Title is required')
await expect('POST', '/crm/team-hub/wiki', { title: 'T', summary: 'S'.repeat(501), body: 'B' }, 400, 'Summary must be at most 500 characters')
await expect('PATCH', `/crm/team-hub/wiki/${art.id}`, { title: 'Guide 2', summary: 'S', body: 'B2' }, 200)
check((await call('GET', '/crm/team-hub/wiki')).json[0].id === art.id, 'wiki newest first')
await expect('DELETE', `/crm/team-hub/wiki/${art.id}`, undefined, 204)
await expect('GET', `/crm/team-hub/wiki/${art.id}`, undefined, 404, 'Resource not found')

// --- the shared admin and the auth flow -----------------------------------------------------------------------------------------------------
check((await call('GET', '/admin/me', undefined, admTok)).status === 200, 'admin me')
check((await call('GET', '/admin/users', undefined, admTok)).json.total === 13, 'admin users: the twelve people and the administrator')
await expect('POST', '/auth/register', { name: 'New', email: 'new@mail.com', password: 'longenough' }, 200, undefined, null)
const mail = store.mails.find((m) => m.to === 'new@mail.com')
check(!!mail && /\/app\/verify\?token=/.test(mail.text), 'the confirmation mail has the link')
await expect('POST', '/auth/login', { email: 'new@mail.com', password: 'longenough' }, 403, 'not_confirmed', null)
await expect('GET', `/auth/verify/${mail!.text.split('token=')[1]!.trim()}`, undefined, 200, undefined, null)
await expect('POST', '/auth/login', { email: 'new@mail.com', password: 'longenough' }, 200, undefined, null)
await expect('POST', '/auth/login', { email: 'new@mail.com', password: 'wrong' }, 401, 'unauthorized', null)
await expect('POST', '/auth/forgot', { email: 'new@mail.com' }, 200, undefined, null)
const reset = store.mails.find((m) => m.template === 'reset')
await expect('POST', '/auth/reset', { token: reset!.text.split('token=')[1]!.split('\n')[0]!, password: 'anotherpass' }, 200, undefined, null)
await expect('POST', '/auth/login', { email: 'new@mail.com', password: 'anotherpass' }, 200, undefined, null)
await expect('GET', '/locales', undefined, 200, undefined, null)


// --- workspaces: the list, the current one, the isolation ----------------------------------------------------------------------------------------
/** A new confirmed account (register, the link of the mail, login); its token. */
async function signUp(email: string, name: string): Promise<string> {
  await call('POST', '/auth/register', { name, email, password: 'longenough' }, null)
  const link = store.mails.filter((m) => m.to === email && m.template === 'confirm').pop()!
  await call('GET', `/auth/verify/${link.text.split('token=')[1]!.split('\n')[0]!.trim()}`, undefined, null)
  return (await call('POST', '/auth/login', { email, password: 'longenough' }, null)).json.token
}

const mine = await expect('GET', '/crm/workspaces', undefined, 200)
check(mine.length === 1 && mine[0].name === 'Demo shop' && mine[0].role === 'owner' && mine[0].members === 8 && mine[0].currency === 'RUB' && mine[0].organization.name === 'Demo company', 'the workspaces of Iron Man', mine)
const demoPid: string = mine[0].id
const teslaWorkspaces = (await call('GET', '/crm/workspaces', undefined, tesla)).json
check((await call('GET', '/crm/workspaces', undefined, admTok)).json.length === 0 && (await call('GET', '/crm/workspaces', undefined, await signIn('homer-simpson@gmail.com', PASSWORD))).json.length === 0, 'the administrator and Homer Simpson have no workspace')
const browns = (await call('GET', '/crm/workspaces', undefined, await signIn('doc-brown@gmail.com', PASSWORD))).json
check(browns.length === 1 && browns[0].name === 'Wholesale' && browns[0].role === 'owner' && browns[0].members === 3, 'the workspace of Doc Brown', browns)
check(teslaWorkspaces.map((p: { name: string }) => p.name).join() === 'Demo shop,Wholesale' && teslaWorkspaces[0].role === 'member' && teslaWorkspaces[1].role === 'admin', 'the workspaces of Nikola Tesla', teslaWorkspaces)
const wholesale: string = teslaWorkspaces[1].id
await expect('GET', '/crm/customers', undefined, 404, 'Workspace not found', token, wholesale)
await expect('GET', '/crm/customers', undefined, 404, 'Workspace not found', token, 'nope')
check((await call('GET', '/crm/customers', undefined, token, ` ${demoPid} `)).json.length === 8, 'the header names the workspace (trimmed)')
const northwind = await call('GET', '/crm/customers', undefined, tesla, wholesale)
check(northwind.status === 200 && northwind.json.map((x: { name: string }) => x.name).join() === 'Blue Harbor Foods,Kestrel Tools', 'Nikola Tesla sees Wholesale', northwind.json)
check((await call('GET', '/crm/customers', undefined, tesla)).json.length === 8, 'without the header the first workspace of the person (Demo shop)')
await expect('GET', `/crm/customers/${northwind.json[0].id}`, undefined, 404, 'Customer not found')
await expect('GET', `/crm/customers/${northwind.json[0].id}`, undefined, 200, undefined, tesla, wholesale)
check((await call('GET', '/crm/overview', undefined, tesla, wholesale)).json.customers === 2, 'the overview is per workspace')
const cur = await expect('GET', '/crm/workspace', undefined, 200)
check(cur.id === demoPid && cur.role === 'owner' && cur.members === 8, 'the current workspace', cur)
await expect('PUT', '/crm/workspace', { name: ' ', currency: 'RUB' }, 400, 'Workspace name is required')
await expect('PUT', '/crm/workspace', { name: 'Shop', currency: 'XXX' }, 400, 'Currency must be one of: RUB, USD, EUR, KZT, BYN')
await expect('PUT', '/crm/workspace', { name: 'x'.repeat(81) }, 400, 'Workspace name must be no longer than 80 characters')
const renamed = await expect('PUT', '/crm/workspace', { name: ' Demo shop ', description: ' Demo ', currency: 'rub' }, 200, undefined, widow)
check(renamed.name === 'Demo shop' && renamed.description === 'Demo' && renamed.role === 'admin', 'an admin updates the workspace', renamed)
await expect('DELETE', '/crm/workspace', undefined, 403, 'Only the owner can delete the workspace', widow)

// --- the team and the invitations --------------------------------------------------------------------------------------------------------------
const team0 = await expect('GET', '/crm/team', undefined, 200)
check(team0.members.length === 8 && team0.members[0].role === 'owner' && team0.members[0].me === true && team0.members[1].handle === 'black-widow' && team0.can_manage === true && team0.invites.length === 0, 'the team', team0)
await expect('POST', '/crm/team/invites', { email: 'nope' }, 400, 'A valid email address is required')
await expect('POST', '/crm/team/invites', { email: 'x@mail.com', role: 'owner' }, 400, 'Role must be one of: admin, member')
await expect('POST', '/crm/team/invites', { email: 'Black-Widow@Gmail.com' }, 409, 'This person is already in the workspace')
const inv = await expect('POST', '/crm/team/invites', { email: ' Invitee@Mail.com ' }, 201)
check(inv.status === 'invited' && inv.email === 'invitee@mail.com' && inv.role === 'member', 'an address without an account is invited', inv)
await expect('POST', '/crm/team/invites', { email: 'invitee@mail.com', role: 'admin' }, 409, 'This address is already invited')
const later = await expect('POST', '/crm/team/invites', { email: 'later@mail.com', role: 'Admin' }, 201)
check(later.role === 'admin', 'invite role normalized')
const laterId = (await call('GET', '/crm/team')).json.invites.find((i: { email: string }) => i.email === 'later@mail.com').id
await expect('DELETE', `/crm/team/invites/${laterId}`, undefined, 204)
await expect('DELETE', `/crm/team/invites/${laterId}`, undefined, 404, 'Invitation not found')
// the invited person signs up: the first request makes the invitation a membership
const invitee = await signUp('invitee@mail.com', 'Invitee')
const theirs = await expect('GET', '/crm/workspaces', undefined, 200, undefined, invitee)
check(theirs.length === 1 && theirs[0].id === demoPid && theirs[0].role === 'member' && theirs[0].members === 9, 'the invitation became a membership', theirs)
check((await call('GET', '/crm/team')).json.invites.length === 0, 'the invitation is gone')
await expect('POST', '/crm/team/invites', { email: 'y@mail.com' }, 403, 'Only the owner or an admin of the workspace can do this', invitee)
await expect('PUT', '/crm/workspace', { name: 'Mine' }, 403, 'Only the owner or an admin of the workspace can do this', invitee)
await expect('DELETE', '/crm/workspace', undefined, 403, 'Only the owner can delete the workspace', invitee)
const team1 = (await call('GET', '/crm/team')).json
const owner = team1.members.find((m: { role: string }) => m.role === 'owner')
const inviteeMember = team1.members.find((m: { email: string }) => m.email === 'invitee@mail.com')
await expect('PATCH', `/crm/team/members/${owner.id}`, { role: 'member' }, 400, 'The owner keeps the role')
await expect('PATCH', `/crm/team/members/${inviteeMember.id}`, { role: 'boss' }, 400, 'Role must be one of: admin, member')
await expect('PATCH', '/crm/team/members/nope', { role: 'admin' }, 404, 'Member not found')
await expect('PATCH', `/crm/team/members/${owner.id}`, { role: 'admin' }, 403, 'Only the owner or an admin of the workspace can do this', invitee)
const team2 = await expect('PATCH', `/crm/team/members/${inviteeMember.id}`, { role: 'admin' }, 200)
check(team2.members.find((m: { id: string }) => m.id === inviteeMember.id).role === 'admin', 'the role changed; the answer is the team')
await expect('DELETE', `/crm/team/members/${owner.id}`, undefined, 400, 'The owner cannot leave the workspace')
await expect('DELETE', `/crm/team/members/${inviteeMember.id}`, undefined, 204, undefined, invitee) // anybody but the owner may leave
await expect('GET', '/crm/customers', undefined, 409, 'Create a workspace first', invitee)
// an existing account joins at once
const back = await expect('POST', '/crm/team/invites', { email: 'invitee@mail.com' }, 201)
check(back.status === 'added', 'an existing account is added at once', back)

// --- a new client: the first workspace makes the organization ------------------------------------------------------------------------------------
const solo = await signUp('solo@mail.com', 'Solo Trader')
await expect('GET', '/crm/overview', undefined, 409, 'Create a workspace first', solo)
check((await call('GET', '/crm/workspaces', undefined, solo)).json.length === 0, 'no workspaces yet')
check((await call('GET', '/crm/me', undefined, solo)).status === 200, 'me works without a workspace')
await expect('POST', '/crm/workspaces', { name: ' ' }, 400, 'Workspace name is required', solo)
await expect('POST', '/crm/workspaces', { name: 7 }, 422, 'invalid body', solo)
const soloP = await expect('POST', '/crm/workspaces', { name: ' Market ', currency: 'usd' }, 201, undefined, solo)
check(soloP.name === 'Market' && soloP.currency === 'USD' && soloP.role === 'owner' && soloP.members === 1 && soloP.organization.name === 'Solo Trader' && soloP.description === '', 'workspace created', soloP)
const soloP2 = await expect('POST', '/crm/workspaces', { name: 'Second' }, 201, undefined, solo)
check(soloP2.organization.id === soloP.organization.id && soloP2.currency === 'RUB', 'the second workspace joins the same organization')
check((await call('GET', '/crm/customers', undefined, solo)).json.length === 0, 'a new workspace is empty')
await expect('GET', '/crm/customers', undefined, 404, 'Workspace not found', token, soloP.id)
const soloOrder = await expect('POST', '/crm/orders', { items: [{ name: 'Box', quantity: 2, unit_price: 1.5 }] }, 201, undefined, solo)
check(soloOrder.number === 'ORD-0001' && soloOrder.currency === 'USD' && soloOrder.total_minor === 300 && soloOrder.status === 'new', 'order numbers are per workspace', soloOrder)
await expect('DELETE', `/crm/workspace`, undefined, 204, undefined, solo, soloP2.id)
check((await call('GET', '/crm/workspaces', undefined, solo)).json.length === 1, 'the workspace is deleted')
await expect('DELETE', `/crm/workspace`, undefined, 204, undefined, solo)
check(store.tables.orders.every((o) => o.workspace_id !== soloP.id), 'deleting a workspace deletes its records')
await expect('GET', '/crm/orders', undefined, 409, 'Create a workspace first', solo)

// --- sellers, orders, finance ------------------------------------------------------------------------------------------------------------------
const sellersList = await expect('GET', '/crm/sellers', undefined, 200)
check(sellersList.length === 3 && sellersList.reduce((s: number, x: { orders: number }) => s + x.orders, 0) === 12, 'the demo sellers', sellersList)
check(sellersList.every((x: { revenue_minor: number; commission_percent: number; commission_minor: number }) => x.commission_minor === Math.floor((x.revenue_minor * x.commission_percent) / 100) && x.revenue_minor > 0), 'commissions of the demo sellers')
const fin0 = await expect('GET', '/crm/finance', undefined, 200)
const paidTotal = store.tables.orders.filter((o) => o.workspace_id === demoPid && ['paid', 'shipped', 'completed'].includes(o.status)).reduce((s, o) => s + o.total_minor, 0)
check(fin0.currency === 'RUB' && fin0.entries.length === 13 && fin0.summary.income_minor === paidTotal && fin0.summary.expense_minor === 457_600 && fin0.summary.balance_minor === paidTotal - 457_600, 'the demo finance', fin0.summary)
check(fin0.entries.every((e: { occurred_on: string }, i: number, a: { occurred_on: string }[]) => i === 0 || a[i - 1]!.occurred_on >= e.occurred_on), 'entries newest first')
check(fin0.summary.by_month.every((m: { month: string }, i: number, a: { month: string }[]) => i === 0 || a[i - 1]!.month < m.month), 'months oldest first')
check(fin0.summary.by_category.map((x: { kind: string; category: string }) => `${x.kind}:${x.category}`).join() === 'expense:Delivery,expense:Marketing,expense:Rent,expense:Salaries,income:Sales', 'categories by kind then name', fin0.summary.by_category)
const ordersList = await expect('GET', '/crm/orders', undefined, 200)
check(ordersList.length === 12 && ordersList[0].number === 'ORD-0012' && ordersList[0].customer_name && ordersList[0].seller_name, 'orders newest first with names', ordersList[0])

await expect('POST', '/crm/sellers', { name: ' ' }, 400, 'Name is required')
await expect('POST', '/crm/sellers', { name: 'S', email: 'bad' }, 400, 'A valid email address is required')
await expect('POST', '/crm/sellers', { name: 'S', commission_percent: 101 }, 400, 'Commission must be between 0 and 100')
const seller = await expect('POST', '/crm/sellers', { name: ' Sam ', commission_percent: 10 }, 201)
check(seller.active === true && seller.orders === 0 && seller.revenue_minor === 0 && seller.commission_minor === 0 && seller.email === '', 'seller created', seller)
const item = (name: string, quantity: number, unit_price: number, product_id?: string) => ({ name, quantity, unit_price, product_id })
await expect('POST', '/crm/orders', { items: [] }, 400, 'An order needs at least one item')
await expect('POST', '/crm/orders', { items: [item(' ', 1, 1)] }, 400, 'Every item needs a name')
await expect('POST', '/crm/orders', { items: [item('x', 0, 1)] }, 400, 'Quantity must be at least 1')
await expect('POST', '/crm/orders', { items: [item('x', 1, -1)] }, 400, 'Price must be a nonnegative number')
await expect('POST', '/crm/orders', { items: [item('x', 1.5, 1)] }, 422, 'invalid body')
await expect('POST', '/crm/orders', { items: [item('x', 1, 1, 'nope')] }, 404, 'Product not found')
await expect('POST', '/crm/orders', { items: [item('x', 1, 1)], status: 'lost' }, 400, 'Status must be one of: new, confirmed, paid, shipped, completed, cancelled')
await expect('POST', '/crm/orders', { items: [item('x', 1, 1)], customer_id: northwind.json[0].id }, 404, 'Customer not found')
await expect('POST', '/crm/orders', { items: [item('x', 1, 1)], seller_id: 'nope' }, 404, 'Seller not found')
await expect('POST', '/crm/orders', { items: [item('x', 1, 1)], ordered_on: '2026-13-01' }, 400, 'Date must be YYYY-MM-DD')
const someCustomer = store.tables.customers.find((x) => x.workspace_id === demoPid)!
const product = store.tables.products.find((x) => x.workspace_id === demoPid)!
const order = await expect('POST', '/crm/orders', { items: [item(' Widget ', 1, 100.01, product.id), item('Tiny', 3, 0.335)], seller_id: seller.id, customer_id: someCustomer.id, ordered_on: '2026-3-5', notes: ' rush ', status: ' NEW ' }, 201)
check(order.number === 'ORD-0013' && order.total_minor === 10001 + 3 * 34 && order.status === 'new' && order.ordered_on === '2026-03-05' && order.notes === 'rush' && order.items[0].name === 'Widget' && order.items[1].product_id === null && order.customer_name === someCustomer.name && order.seller_name === 'Sam' && order.currency === 'RUB', 'order created', order)
const incomeOf = (id: string) => store.tables.finance_entries.filter((e) => e.order_id === id)
check(incomeOf(order.id).length === 0, 'a new order books nothing')
check((await call('GET', `/crm/sellers/${seller.id}`)).json.orders === 1 && (await call('GET', `/crm/sellers/${seller.id}`)).json.revenue_minor === 0, 'an unpaid order is not revenue')
await expect('PATCH', `/crm/orders/${order.id}`, { status: 'gone' }, 400, 'Status must be one of: new, confirmed, paid, shipped, completed, cancelled')
await expect('PATCH', '/crm/orders/nope', { status: 'paid' }, 404, 'Order not found')
const paid = await expect('PATCH', `/crm/orders/${order.id}`, { status: 'paid' }, 200)
check(paid.status === 'paid' && incomeOf(order.id).length === 1 && incomeOf(order.id)[0]!.amount_minor === 10103 && incomeOf(order.id)[0]!.category === 'Sales' && incomeOf(order.id)[0]!.note === 'Order ORD-0013' && incomeOf(order.id)[0]!.kind === 'income', 'a paid order books its income', incomeOf(order.id))
await expect('PATCH', `/crm/orders/${order.id}`, { status: 'shipped' }, 200)
await expect('PUT', `/crm/orders/${order.id}`, { items: [item('Widget', 2, 100)], seller_id: seller.id, status: 'completed' }, 200)
check(incomeOf(order.id).length === 1, 'the income is booked once')
const s2 = await expect('GET', `/crm/sellers/${seller.id}`, undefined, 200)
check(s2.revenue_minor === 20000 && s2.commission_minor === 2000, 'seller revenue and commission', s2)
const odd = await expect('PUT', `/crm/sellers/${seller.id}`, { name: 'Sam', commission_percent: 3.3 }, 200)
check(odd.commission_minor === Math.floor((20000 * 3.3) / 100) && odd.commission_minor === 660, 'commission rounded down', odd)
await expect('PUT', '/crm/orders/nope', { items: [item('x', 1, 1)] }, 404, 'Order not found')
await expect('PUT', '/crm/orders/nope', { items: [] }, 400, 'An order needs at least one item')
const custOrders = await expect('GET', `/crm/customers/${someCustomer.id}/orders`, undefined, 200)
check(custOrders.length >= 1 && custOrders.every((o: { customer_id: string }) => o.customer_id === someCustomer.id) && !custOrders.some((o: { id: string }) => o.id === order.id), 'the orders of a customer (the PUT dropped the customer)', custOrders.length)
await expect('GET', '/crm/customers/nope/orders', undefined, 404, 'Customer not found')
await expect('DELETE', `/crm/sellers/${seller.id}`, undefined, 204)
const orphan = await expect('GET', `/crm/orders/${order.id}`, undefined, 200)
check(orphan.seller_id === null && orphan.seller_name === null, 'deleting a seller keeps its orders')
await expect('DELETE', `/crm/orders/${order.id}`, undefined, 204)
await expect('GET', `/crm/orders/${order.id}`, undefined, 404, 'Order not found')
check(store.tables.finance_entries.some((e) => e.note === 'Order ORD-0013' && e.order_id === null), 'the income of a deleted order stays without the link')
const next = await expect('POST', '/crm/orders', { items: [item('x', 1, 0)], status: 'paid' }, 201)
check(next.number === 'ORD-0013' && incomeOf(next.id).length === 0, 'the next free number; a zero total books nothing', next)

await expect('POST', '/crm/finance/entries', { kind: 'gift', amount: 1 }, 400, 'Kind must be one of: income, expense')
await expect('POST', '/crm/finance/entries', { kind: 'expense', amount: 0 }, 400, 'Amount must be a positive number')
await expect('POST', '/crm/finance/entries', { kind: 'expense', amount: 0.004 }, 400, 'Amount must be a positive number')
await expect('POST', '/crm/finance/entries', { kind: 'expense', amount: 1, occurred_on: 'yesterday' }, 400, 'Date must be YYYY-MM-DD')
await expect('POST', '/crm/finance/entries', { kind: 'expense' }, 422, 'invalid body')
const entry = await expect('POST', '/crm/finance/entries', { kind: ' Expense ', amount: 12.5, category: ' ', note: ' Coffee ', occurred_on: '2020-01-15' }, 201)
check(entry.kind === 'expense' && entry.amount_minor === 1250 && entry.currency === 'RUB' && entry.order_id === null && entry.note === 'Coffee' && entry.occurred_on === '2020-01-15', 'entry created', entry)
const fin1 = (await call('GET', '/crm/finance')).json
check(fin1.summary.by_month[0].month === '2020-01' && fin1.summary.by_category.some((x: { category: string; amount_minor: number }) => x.category === 'Other' && x.amount_minor === 1250) && fin1.entries.at(-1).id === entry.id, 'a blank category is Other; the oldest entry is last', fin1.summary.by_month[0])
const edited = await expect('PUT', `/crm/finance/entries/${entry.id}`, { kind: 'income', amount: 2, category: 'Refund' }, 200)
check(edited.kind === 'income' && edited.amount_minor === 200 && edited.category === 'Refund', 'entry updated', edited)
await expect('PUT', '/crm/finance/entries/nope', { kind: 'income', amount: 2 }, 404, 'Finance entry not found')
await expect('PUT', `/crm/finance/entries/${entry.id}`, { kind: 'income', amount: 2 }, 404, 'Finance entry not found', tesla, wholesale)
await expect('DELETE', `/crm/finance/entries/${entry.id}`, undefined, 204)
await expect('DELETE', `/crm/finance/entries/${entry.id}`, undefined, 404, 'Finance entry not found')

// --- the support view of the internal admin ------------------------------------------------------------------------------------------------
await expect('GET', '/crm/admin/organizations', undefined, 403, 'forbidden')
await expect('GET', '/crm/admin/organizations', undefined, 401, 'unauthorized', null)
const orgs = await expect('GET', '/crm/admin/organizations', undefined, 200, undefined, admTok)
const demoOrg = orgs.find((o: { name: string }) => o.name === 'Demo company')
check(orgs.length === 3 && demoOrg.owner.email === 'iron-man@gmail.com' && demoOrg.workspaces === 1 && demoOrg.members === 9 && orgs.find((o: { name: string }) => o.name === 'Solo Trader').workspaces === 0, 'the organizations', orgs)
const detail = await expect('GET', `/crm/admin/organizations/${demoOrg.id}`, undefined, 200, undefined, admTok)
const counts = Object.fromEntries(detail.workspaces[0].counts.map((x: { key: string; count: number }) => [x.key, x.count]))
check(detail.workspaces.length === 1 && detail.workspaces[0].members.length === 9 && counts.customers === 8 && counts.orders === 13 && counts.sellers === 3 && counts.contacts === 1000 && counts.support_tickets === 8 && detail.workspaces[0].counts.length === 12, 'the organization in detail', counts)
await expect('GET', '/crm/admin/organizations/nope', undefined, 404, 'Organization not found', admTok)

console.log(failed ? `${failed} of ${total} checks failed` : `all ${total} checks passed`)
process.exit(failed ? 1 : 0)
