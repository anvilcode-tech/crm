// A check of the prototype backend without a browser: every route family of /api/crm with the demo account, error cases included.
//   pnpm dlx tsx --tsconfig server/tsconfig.selfcheck.json server/selfcheck.mts   (prints one line per failed check; exit code 1 when any fails)
import { app } from './app'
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
async function call(method: string, path: string, body?: unknown, as: string | null = token): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (as) headers.authorization = `Bearer ${as}`
  const res = await app.request(`http://localhost/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, json: text ? JSON.parse(text) : null }
}
const expect = async (method: string, path: string, body: unknown, status: number, error?: string, as: string | null = token) => {
  const r = await call(method, path, body, as)
  check(r.status === status && (error === undefined || r.json?.error === error), `${method} ${path} -> ${status}${error ? ` "${error}"` : ''}`, r)
  return r.json
}

// --- the session -------------------------------------------------------------------------------------------------------------------------
await expect('GET', '/crm/leads', undefined, 401, 'unauthorized', null)
const login = await expect('POST', '/auth/login', { email: 'user@mail.com', password: 'pass' }, 200, undefined, null)
token = login.token
const meRow = await expect('GET', '/crm/me', undefined, 200)
check(meRow.handle === 'user' && meRow.can_manage === false && meRow.roles.includes('user'), 'me', meRow)
const adminLogin = await call('POST', '/auth/login', { email: 'admin@mail.com', password: 'admin' }, null)
check((await call('GET', '/crm/me', undefined, adminLogin.json.token)).json.can_manage === true, 'admin can manage')
check((await call('GET', '/auth/current')).json.email === 'user@mail.com', 'auth/current')
await expect('PUT', '/auth/preferences', { locale: 'ru' }, 200)
check((await call('GET', '/crm/me')).json.locale === 'ru', 'locale kept')
await expect('PUT', '/auth/preferences', { locale: 'xx' }, 422)

// --- overview, stats, analytics ------------------------------------------------------------------------------------------------------------
const ov = await expect('GET', '/crm/overview', undefined, 200)
check(ov.contacts === 1000 && ov.open_leads === 8 && ov.leads_by_status.length === 6 && ov.recent_tasks.length === 6, 'overview', ov)
const stats = await expect('GET', '/crm/stats', undefined, 200)
check(stats.collections.length === 12 && stats.total > 1000, 'stats')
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

// --- accounts -----------------------------------------------------------------------------------------------------------------------------
const acc = await expect('POST', '/crm/accounts', { name: ' Engines ', industry: ' Tech ' }, 201)
check(acc.name === 'Engines' && acc.industry === 'Tech' && acc.phone === '', 'account created')
await expect('POST', '/crm/accounts', { name: '' }, 400, 'Account name is required')
const ac = await expect('POST', `/crm/accounts/${acc.id}/contacts`, { name: 'Ada', email: 'ada@engines.test', title: 'CEO' }, 201)
await expect('POST', `/crm/accounts/${acc.id}/contacts`, { name: '', email: 'a@b.test' }, 400, 'Contact name is required')
await expect('POST', `/crm/accounts/${acc.id}/contacts`, { name: 'A', email: 'nope' }, 400, 'A valid email address is required')
await expect('POST', '/crm/accounts/nope/contacts', { name: 'A', email: 'a@b.test' }, 404, 'Account not found')
check((await call('GET', `/crm/accounts/${acc.id}/contacts`)).json.length === 1, 'account contacts listed')
await expect('DELETE', `/crm/accounts/${accounts0()}/contacts/${ac.id}`, undefined, 404, 'Account contact not found')
await expect('DELETE', `/crm/accounts/${acc.id}/contacts/${ac.id}`, undefined, 204)
await call('POST', `/crm/accounts/${acc.id}/contacts`, { name: 'Bo', email: 'bo@engines.test' })
await expect('DELETE', `/crm/accounts/${acc.id}`, undefined, 204)
check(store.tables.account_contacts.every((c) => c.account_id !== acc.id), 'account contacts cascade')
await expect('GET', `/crm/accounts/${acc.id}`, undefined, 404, 'Account not found')
function accounts0() {
  return store.tables.accounts[0]!.id
}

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
const c1 = await expect('POST', '/crm/team-hub/comments', { entity_type: 'task', entity_id: 't_1', body: 'Hi @admin, @admin. and @user.' }, 201)
check(c1.author_id === 'user' && c1.author_name === 'Demo User' && c1.mentions.join() === 'admin,user' && /^\d{4}-\d\d-\d\dT.*Z$/.test(c1.created_at), 'comment mentions', c1)
const adminNotes = (await call('GET', '/crm/team-hub/notifications?user_id=admin')).json
check(adminNotes.some((n: { comment_id: string }) => n.comment_id === c1.id), 'the mentioned person is notified')
check(!(await call('GET', '/crm/team-hub/notifications')).json.some((n: { comment_id: string }) => n.comment_id === c1.id), 'no notification for the author')
await expect('POST', '/crm/team-hub/comments', { entity_type: 'planet', entity_id: 'x', body: 'b' }, 400, 'Entity type must be workspace, project, task, contact, or deal')
await expect('POST', '/crm/team-hub/comments', { entity_type: 'task', entity_id: 'x', body: ' ' }, 400, 'Comment is required')
await expect('POST', '/crm/team-hub/comments', { entity_type: 'task', entity_id: 'x', body: 'b', author_id: ' ' }, 400, 'Author id is required')
const listed = await call('GET', '/crm/team-hub/comments?entity_type=task&entity_id=t_1')
check(listed.json.length >= 2, 'comments listed', listed)
const note = adminNotes.find((n: { comment_id: string }) => n.comment_id === c1.id)
await expect('PATCH', `/crm/team-hub/notifications/${note.id}`, {}, 404, 'Resource not found') // the owner is admin, the viewer is user
const read = await expect('PATCH', `/crm/team-hub/notifications/${note.id}`, { user_id: 'admin' }, 200)
check(read.read === true, 'notification read')
await expect('GET', '/crm/team-hub/notifications?user_id=', undefined, 400, 'User id is required')
const art = await expect('POST', '/crm/team-hub/wiki', { title: ' Guide ', summary: 'S', body: 'B' }, 201)
check(art.author_id === 'user' && art.title === 'Guide', 'article created')
await expect('POST', '/crm/team-hub/wiki', { title: '', summary: 'S', body: 'B' }, 400, 'Title is required')
await expect('POST', '/crm/team-hub/wiki', { title: 'T', summary: 'S'.repeat(501), body: 'B' }, 400, 'Summary must be at most 500 characters')
await expect('PATCH', `/crm/team-hub/wiki/${art.id}`, { title: 'Guide 2', summary: 'S', body: 'B2' }, 200)
check((await call('GET', '/crm/team-hub/wiki')).json[0].id === art.id, 'wiki newest first')
await expect('DELETE', `/crm/team-hub/wiki/${art.id}`, undefined, 204)
await expect('GET', `/crm/team-hub/wiki/${art.id}`, undefined, 404, 'Resource not found')

// --- the shared admin and the auth flow -----------------------------------------------------------------------------------------------------
const adminToken = adminLogin.json.token
check((await call('GET', '/admin/me', undefined, adminToken)).status === 200, 'admin me')
check((await call('GET', '/admin/users', undefined, adminToken)).json.total >= 2, 'admin users')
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

console.log(failed ? `${failed} of ${total} checks failed` : `all ${total} checks passed`)
process.exit(failed ? 1 : 0)
