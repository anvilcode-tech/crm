// The demo data. Who the people are is ./people.ts: the cast of every service, or the neutral "Demo User" and "Demo Admin" of the public demo. Like the backend seed
// (backend/src/seed.rs) the first person owns the organization "Demo company" with the workspace "Demo shop" and its team, which holds the CRM content of the legacy seed (a thousand
// deterministic contacts, leads in every stage, tasks, products, tickets, customers) plus a few rows of every other collection (customer contacts, price books, quotes,
// documents, automation rules, wiki articles, comments with a mention and the notifications they made) and the sales: 3 sellers, 12 orders in every status with their
// income, 5 expenses. A second client, "Northwind Traders" / "Wholesale", has its own owner and two customers: the owner of "Demo shop" does not see it.
import { ensureDefaultRoles, scheduledTask } from '@lab/admin-server'
import { PAID_STATUSES, type Contact, type FeatureRelease, type FeatureState, type FeatureTests, type Lead, type OrderStatus, type Task } from '../../shared/schemas'
import { ACCOUNTS, PARTS, type Member } from './people'
import { handleOf } from './repo'
import { adminTables, clear, nextId, store, type UserRow } from './store'
import { COMPANIES, FIRST_NAMES, LAST_NAMES, TITLES } from './seed-words'

/** Who the Storybook signs in as: the owner of "Demo shop" and the administrator. */
export const DEMO = PARTS.shop[0]!.who
export const ADMIN = PARTS.admin

/** How many demo contacts: 1000 like the legacy seed. */
export const CONTACT_COUNT = 1000

/** A cheap deterministic mixer (the u64 arithmetic of the legacy seed): the demo data is the same on every run. */
function mix(index: number, salt: number): bigint {
  const u64 = (v: bigint) => BigInt.asUintN(64, v)
  let value = u64(BigInt(index + 1) * 0x9e3779b97f4a7c15n + BigInt(salt) * 0x123456789abcdef1n)
  value ^= value >> 29n
  value = u64(value * 0xbf58476d1ce4e5b9n)
  value ^= value >> 32n
  return value
}
const pick = <T>(list: T[], index: number, salt: number): T => list[Number(mix(index, salt) % BigInt(list.length))]!
/** True for about one index in `oneIn`. */
const chance = (index: number, salt: number, oneIn: number) => mix(index, salt) % BigInt(oneIn) === 0n

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '-').split('-').filter(Boolean).join('-')

/** `count` distinct demo contacts; about one in twenty has no company and one in ten no job title. */
export function demoContacts(count: number): Omit<Contact, 'id'>[] {
  const used = new Set<string>()
  return Array.from({ length: count }, (_, index) => {
    const first = pick(FIRST_NAMES, index, 1)
    const last = pick(LAST_NAMES, index, 2)
    const company = chance(index, 3, 20) ? '' : pick(COMPANIES, index, 4)
    const title = chance(index, 5, 10) ? '' : pick(TITLES, index, 6)
    const domain = company ? `${slug(company)}.example` : 'mail.example'
    let email = `${slug(first)}.${slug(last)}@${domain}`
    if (used.has(email)) email = `${slug(first)}.${slug(last)}${index + 1}@${domain}`
    used.add(email)
    return { name: `${first} ${last}`, email, company, title }
  })
}

const iso = (d: Date) => d.toISOString()
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const minutesAgo = (n: number) => iso(new Date(Date.now() - n * 60_000))

/** Makes every table from nothing: the roles of the admin, the people and the CRM content. */
export function seed(): void {
  clear()
  const t = store.tables
  ensureDefaultRoles(adminTables(), nextId)
  for (const a of ACCOUNTS) {
    t.users.push({ id: nextId('u'), name: a.name, email: a.email, active: true, createdAt: Date.now(), passwordHash: `h:${a.password}`, roleNames: a === ADMIN ? ['admin', 'user'] : ['user'], locale: null })
  }
  t.system_tasks.push(
    scheduledTask(nextId, { name: 'Expired sessions cleanup', description: 'Removes the sessions that were not used for a month.', handler: 'sessions.cleanup', payload: {}, ranMinutesAgo: 40, runs: 336 }),
  )

  // the tenants (backend seed.rs: DEMO_SHOP, WHOLESALE)
  const pid = workspaceOf('Demo company', 'Demo shop', 'The demo data of AnvilCode CRM', PARTS.shop)
  positionsOf(pid, PARTS.shop)
  const wholesale = workspaceOf('Northwind Traders', 'Wholesale', 'A second client with a team of its own', PARTS.wholesale)
  for (const [name, industry] of [['Blue Harbor Foods', 'Food'], ['Kestrel Tools', 'Hardware']] as const) {
    t.customers.push({ workspace_id: wholesale, id: nextId('customer'), name, industry, website: '', phone: '', email: '', notes: '' })
  }

  // contacts: a thousand, deterministic, so lists have real pagination, sorting and filtering
  for (const c of demoContacts(CONTACT_COUNT)) t.contacts.push({ ...c, id: nextId('contact'), workspace_id: pid })

  // leads in every stage
  const leads: [string, string, Lead['status'], number, string | null][] = [
    ['Dana Whitfield', 'Hooli', 'New', 35, null],
    ['Marco Rossi', 'Globex', 'New', 42, null],
    ['Priya Nair', 'Initech', 'Qualified', 68, null],
    ['Tomas Silva', 'Stark Industries', 'Qualified', 74, null],
    ['Hana Suzuki', 'Wonka Foods', 'Proposal', 81, null],
    ['Lena Hansen', 'Acme Corp', 'Proposal', 77, null],
    ['Omar Okafor', 'Cyberdyne', 'Negotiation', 88, null],
    ['Sofia Moreau', 'Pied Piper', 'Negotiation', 91, null],
    ['Jonas Mueller', 'Wayne Enterprises', 'Won', 100, 'Signed the annual plan'],
    ['Irene Novak', 'Soylent', 'Won', 100, 'Upgraded after the pilot'],
    ['Victor Kowalski', 'Umbrella Health', 'Lost', 20, 'Chose a competitor'],
    ['Nina Ferrari', 'Oscorp', 'Lost', 15, 'No budget this year'],
  ]
  for (const [name, company, status, score, reason] of leads) {
    t.leads.push({ workspace_id: pid, id: nextId('lead'), name, company, email: `${slug(name)}@${slug(company)}.example`, status, qualification_score: score, outcome_reason: reason, phone: '', source: '', owner: '', note: '', created_at: new Date().toISOString() })
  }

  // customers (the former accounts) and the people of some of them
  const customers: [string, string, string, string][] = [
    ['Hooli', 'Technology', 'https://hooli.example', '+1 415 555 0101'],
    ['Globex', 'Manufacturing', 'https://globex.example', '+1 212 555 0102'],
    ['Initech', 'Software', 'https://initech.example', '+1 512 555 0103'],
    ['Stark Industries', 'Defense', 'https://stark.example', '+1 310 555 0104'],
    ['Wonka Foods', 'Food & Beverage', 'https://wonka.example', '+44 20 5550 0105'],
    ['Pied Piper', 'Technology', 'https://piedpiper.example', '+1 650 555 0106'],
    ['Wayne Enterprises', 'Conglomerate', 'https://wayne.example', '+1 718 555 0107'],
    ['Umbrella Health', 'Healthcare', 'https://umbrella.example', '+49 30 5550 0108'],
  ]
  const customerIds = customers.map(([name, industry, website, phone]) => {
    const id = nextId('customer')
    t.customers.push({ workspace_id: pid, id, name, industry, website, phone, email: '', notes: '' })
    return id
  })
  const people: [number, string, string, string][] = [
    [0, 'Gavin Belson', 'Chief Executive', '+1 415 555 0111'],
    [0, 'Jian Yang', 'Product Manager', '+1 415 555 0112'],
    [1, 'Hank Scorpio', 'Founder', '+1 212 555 0121'],
    [2, 'Bill Lumbergh', 'Operations Manager', '+1 512 555 0131'],
    [3, 'Pepper Potts', 'Chief Executive', '+1 310 555 0141'],
    [5, 'Richard Hendricks', 'Chief Technology Officer', '+1 650 555 0161'],
  ]
  for (const [i, name, title, phone] of people) {
    t.customer_contacts.push({ workspace_id: pid, id: nextId('cc'), customer_id: customerIds[i]!, name, email: `${slug(name)}@${slug(customers[i]![0])}.example`, title, phone })
  }

  // tasks, with a running-free history: one finished timer and one reminder
  const today = new Date()
  const [first, other, third] = PARTS.assignees
  const tasks: [string, Task['priority'], Task['status'], string][] = [
    ['Call Dana about the pilot', 'high', 'todo', first],
    ['Prepare the Globex proposal', 'high', 'in_progress', other],
    ['Send the onboarding checklist', 'medium', 'todo', first],
    ['Review Q4 pipeline', 'medium', 'in_progress', third],
    ['Update the pricing sheet', 'low', 'todo', other],
    ['Follow up with Stark Industries', 'high', 'todo', third],
    ['Clean duplicate contacts', 'low', 'done', first],
    ['Draft the renewal quote', 'medium', 'done', other],
    ['Schedule the product demo', 'medium', 'todo', first],
    ['Collect testimonials', 'low', 'in_progress', third],
  ]
  tasks.forEach(([title, priority, status, assignee], i) => {
    t.tasks.push({ workspace_id: pid, id: nextId('t'), title, description: null, due_date: ymd(addDays(today, i + 1)), priority, assignee, status })
  })
  const nowSec = Math.floor(Date.now() / 1000)
  const second = t.tasks[1]!
  t.time_entries.push({ workspace_id: pid, id: nextId('te'), task_id: second.id, started_at: nowSec - 7200, stopped_at: nowSec - 5400, duration_seconds: 1800 })
  t.reminders.push({ workspace_id: pid, id: nextId('rem'), task_id: t.tasks[0]!.id, message: 'Ask about the budget owner before the call', created_at: nowSec - 3600, dismissed_at: null })

  // the catalog
  const products: [string, string, number, 'in_stock' | 'low_stock' | 'out_of_stock'][] = [
    ['Starter plan', 'PLAN-START', 29, 'in_stock'],
    ['Team plan', 'PLAN-TEAM', 99, 'in_stock'],
    ['Business plan', 'PLAN-BIZ', 249, 'in_stock'],
    ['Onboarding workshop', 'SRV-ONBOARD', 1250, 'in_stock'],
    ['Data migration', 'SRV-MIGRATE', 3400, 'low_stock'],
    ['Priority support', 'SRV-SUPPORT', 490, 'in_stock'],
    ['Branded mug', 'GOODS-MUG', 12, 'in_stock'],
    ['Hoodie', 'GOODS-HOODIE', 45, 'low_stock'],
    ['Sticker pack', 'GOODS-STICKERS', 6, 'out_of_stock'],
    ['Conference pass', 'EVENT-PASS', 320, 'in_stock'],
  ]
  const productRows = products.map(([name, sku, price, stock_status]) => {
    const row = { workspace_id: pid, id: nextId('product'), name, sku, description: `${name} from the AnvilCode CRM catalog.`, price, stock_status }
    t.products.push(row)
    return row
  })
  const entry = (i: number, tiers: [number, number][]) => ({ product_id: productRows[i]!.id, sku: productRows[i]!.sku, name: productRows[i]!.name, tiers: tiers.map(([min_quantity, unit_price_minor]) => ({ min_quantity, unit_price_minor })) })
  t.price_books.push(
    {
      workspace_id: pid, id: nextId('pb'), name: 'Standard 2026', currency: 'USD',
      entries: [entry(1, [[1, 9900], [10, 8900], [50, 7900]]), entry(2, [[1, 24900], [5, 22900]]), entry(5, [[1, 49000]])].sort((a, b) => (a.product_id < b.product_id ? -1 : 1)),
      bundles: [{ id: 'bundle-team-business', name: 'Team and business plans', product_ids: [productRows[1]!.id, productRows[2]!.id].sort(), discount_basis_points: 1000 }],
    },
    { workspace_id: pid, id: nextId('pb'), name: 'Merchandise', currency: 'EUR', entries: [entry(6, [[1, 1200], [20, 950]]), entry(7, [[1, 4500]]), entry(8, [[1, 600], [10, 450]])].sort((a, b) => (a.product_id < b.product_id ? -1 : 1)), bundles: [] },
  )

  // quotes and documents
  const quote = (customer: string, email: string, currency: string, items: [string, number, number][], status: 'Draft' | 'Sent' | 'Accepted' | 'Declined' | 'Expired', number: string, notes: string | null) => {
    const line_items = items.map(([description, quantity, unit_price_minor]) => ({ description, quantity, unit_price_minor }))
    const row = { workspace_id: pid, id: nextId('quote'), quote_number: number, customer_name: customer, customer_email: email, currency, line_items, total_minor: line_items.reduce((s, l) => s + l.quantity * l.unit_price_minor, 0), status, valid_until: '30 days', notes }
    t.quotes.push(row)
    return row
  }
  const q1 = quote('Globex', 'hank.scorpio@globex.example', 'USD', [['Team plan, 25 seats', 25, 9900], ['Onboarding workshop', 1, 125000]], 'Sent', 'Q-1A2B3C4D', 'Pricing holds until the end of the quarter.')
  quote('Hooli', 'gavin.belson@hooli.example', 'USD', [['Business plan, 100 seats', 100, 24900]], 'Draft', 'Q-5E6F7A8B', null)
  quote('Wayne Enterprises', 'finance@wayne.example', 'EUR', [['Priority support', 12, 49000], ['Data migration', 1, 340000]], 'Accepted', 'Q-9C0D1E2F', 'Billed yearly.')
  t.documents.push(
    { workspace_id: pid, id: nextId('doc'), quote_id: q1.id, title: 'Globex master services agreement', content: 'Draft of the agreement for the Globex pilot.\nThe terms follow the quote.', status: 'Draft' },
    { workspace_id: pid, id: nextId('doc'), quote_id: null, title: 'Onboarding checklist', content: '1. Create the workspace.\n2. Invite the team.\n3. Import the contacts.', status: 'Final' },
  )

  // support
  const tickets: [string, string, 'low' | 'medium' | 'high', 'open' | 'in_progress' | 'resolved' | 'closed'][] = [
    ['Cannot reset my password', 'The reset email never arrives.', 'high', 'open'],
    ['Invoice shows the wrong VAT', 'Please reissue invoice 1042.', 'medium', 'in_progress'],
    ['Export to CSV is slow', 'Exporting 10k rows takes a minute.', 'low', 'open'],
    ['Add a teammate', 'How do I invite a new colleague?', 'low', 'resolved'],
    ['Webhook returns 500', 'Our webhook endpoint fails on quote.created.', 'high', 'in_progress'],
    ['Change the billing email', 'We moved to billing@globex.example.', 'low', 'closed'],
    ['Dark mode glitch', 'Some badges are unreadable in dark mode.', 'medium', 'open'],
    ['Need an API key', 'Requesting a key for the sandbox.', 'medium', 'resolved'],
  ]
  for (const [title, description, priority, status] of tickets) t.tickets.push({ workspace_id: pid, id: nextId('ticket'), title, description, priority, status })

  // automation rules
  t.rules.push(
    { workspace_id: pid, id: nextId('rule'), name: 'Escalate hot leads', trigger: 'lead_changed', days: 0, condition: { field: 'qualification_score', operator: 'greater_than', value: '80' }, action: { kind: 'create_task', value: 'Call the lead today' }, enabled: true },
    { workspace_id: pid, id: nextId('rule'), name: 'Qualify warm leads', trigger: 'lead_changed', days: 0, condition: { field: 'qualification_score', operator: 'greater_than', value: '60' }, action: { kind: 'set_lead_status', value: 'Qualified' }, enabled: false },
    { workspace_id: pid, id: nextId('rule'), name: `Route new leads to ${first}`, trigger: 'lead_changed', days: 0, condition: { field: 'lead_status', operator: 'equals', value: 'New' }, action: { kind: 'assign_owner', value: first }, enabled: false },
  )

  // the wiki, the comments and the notifications: the colleague mentions the owner and the owner answers
  const colleague = { id: handleOf(PARTS.colleague), name: PARTS.colleague.name }
  const owner = { id: handleOf(DEMO), name: DEMO.name }
  const stamp = (m: number) => minutesAgo(m)
  t.articles.push(
    { workspace_id: pid, id: nextId('article'), title: 'How we qualify a lead', summary: 'The three questions to ask before a lead moves to Qualified.', body: 'Budget, authority and timing.\n\nAsk about all three on the first call and write the answers into the lead.', author_id: colleague.id, author_name: colleague.name, updated_at: stamp(60 * 24 * 3) },
    { workspace_id: pid, id: nextId('article'), title: 'Support response times', summary: 'What we promise customers and how we measure it.', body: 'High priority tickets get a first answer within one hour, medium within four, low within a day.', author_id: colleague.id, author_name: colleague.name, updated_at: stamp(60 * 24) },
    { workspace_id: pid, id: nextId('article'), title: 'Quote checklist', summary: 'Check these before a quote leaves the building.', body: 'Currency, validity, line items and the customer address. Link the contract document to the quote.', author_id: owner.id, author_name: owner.name, updated_at: stamp(120) },
  )
  const firstTask = t.tasks[0]!
  const comment = (entity_type: 'task' | 'contact' | 'deal', entity_id: string, author: { id: string; name: string }, body: string, mentions: string[], minutes: number) => {
    const row = { workspace_id: pid, id: nextId('comment'), entity_type, entity_id, author_id: author.id, author_name: author.name, body, mentions, created_at: stamp(minutes) }
    t.comments.push(row)
    return row
  }
  const c1 = comment('task', firstTask.id, colleague, `@${owner.id} please check the budget before this call.`, [owner.id], 90)
  comment('task', firstTask.id, owner, `Will do, thanks @${colleague.id}.`, [colleague.id], 45)
  comment('deal', t.leads[6]!.id, owner, 'Legal is reviewing the terms.', [], 20)
  t.notifications.push(
    { workspace_id: pid, id: nextId('notif'), user_id: owner.id, actor_id: colleague.id, actor_name: colleague.name, kind: 'mention', message: `${colleague.name} mentioned you in a comment`, entity_type: 'task', entity_id: firstTask.id, comment_id: c1.id, read: false, created_at: stamp(90) },
    { workspace_id: pid, id: nextId('notif'), user_id: colleague.id, actor_id: owner.id, actor_name: owner.name, kind: 'mention', message: `${owner.name} mentioned you in a comment`, entity_type: 'task', entity_id: firstTask.id, comment_id: t.comments[1]!.id, read: true, created_at: stamp(45) },
  )

  sales(pid, customerIds, productRows)
  roadmap(pid)
}

/** A project with its roadmap: the site and the phone app of a shop, features in every state (the function `roadmap` of the backend seed). */
function roadmap(pid: string): void {
  const t = store.tables
  const id = nextId('project')
  t.projects.push({
    workspace_id: pid, id, name: 'Online store', website: 'https://store.example', description: 'The site and the phone app of the shop.', customer_id: null, updated_at: iso(new Date()),
    next_steps: ['Release the saved addresses', 'Build the wish list in the phone app', 'Write a browser test for the search'],
  })
  // group, name, description, web, phone, web release, phone release, tests, missing, test files
  const rows: [string, string, string, FeatureState, FeatureState, FeatureRelease, FeatureRelease, FeatureTests, string, string][] = [
    ['Catalog', 'Product pages', 'Photos, the price, the stock and similar products.', 'done', 'done', 'production', 'production', 'both', '', 'e2e/product.spec.ts;api/product.test.ts'],
    ['Catalog', 'Search', 'Search by name with filters by price and category.', 'done', 'partial', 'production', 'production', 'api', 'The phone app has no filters', 'api/search.test.ts'],
    ['Catalog', 'Wish list', 'A customer keeps products for later.', 'done', 'missing', 'staging', 'none', 'both', 'Not in the phone app yet', 'e2e/wish-list.spec.ts;api/wish-list.test.ts'],
    ['Orders', 'Cart and checkout', 'The cart, the delivery and the payment.', 'done', 'done', 'production', 'production', 'e2e', '', 'e2e/checkout.spec.ts'],
    ['Orders', 'Saved addresses', 'A customer picks an address of an earlier order.', 'done', 'missing', 'local', 'none', 'none', 'Not in the phone app yet', ''],
    ['Orders', 'Returns', 'A customer asks to return an order and follows the answer.', 'missing', 'missing', 'none', 'none', 'none', 'The rules of a return are not decided', ''],
    ['Administration', 'Stock import', 'The stock comes from a file once a day.', 'partial', 'na', 'staging', 'none', 'api', 'Errors of the file are not shown', 'api/import.test.ts'],
  ]
  const list = (s: string) => s.split(';').filter(Boolean)
  for (const [group, name, description, web, phone, web_release, phone_release, tests, missing, file] of rows) {
    t.project_features.push({ workspace_id: pid, id: nextId('feature'), project_id: id, group, name, description, web, phone, web_release, phone_release, tests, rerun: name === 'Wish list', missing: list(missing), tasks: [], test_files: list(file) })
  }
}

/** The people of the demo workspace (CRM-10, the function `people` of the backend seed): two departments with their positions, and who has which. */
function positionsOf(pid: string, team: Member[]): void {
  const t = store.tables
  const made: Record<string, { id: string; salary: number }> = {}
  for (const [dep, list] of [['Management', [['Director', 30_000_000], ['Accountant', 16_000_000]]], ['Sales', [['Sales manager', 12_000_000], ['Support specialist', 9_000_000]]]] as const) {
    const d = { id: nextId('department'), workspace_id: pid, name: dep, created_at: iso(new Date()) }
    t.departments.push(d)
    for (const [name, salary] of list) {
      const p = { id: nextId('position'), workspace_id: pid, department_id: d.id, name, default_salary_minor: salary, created_at: iso(new Date()) }
      t.positions.push(p)
      made[name] = { id: p.id, salary }
    }
  }
  for (const { who, position } of team) {
    const m = t.workspace_members.find((x) => x.workspace_id === pid && x.user_id === userOf(who.email).id)
    const p = position ? made[position] : undefined
    if (m && p) Object.assign(m, { position_id: p.id, salary_minor: p.salary })
  }
}

const userOf = (email: string): UserRow => store.tables.users.find((u) => u.email === email)!

/** A workspace of a new organization, owned by the first person of its team; its id. */
function workspaceOf(orgName: string, name: string, description: string, team: Member[]): string {
  const t = store.tables
  const org = { id: nextId('org'), name: orgName, owner_id: userOf(team[0]!.who.email).id, created_at: iso(new Date()) }
  t.organizations.push(org)
  const workspace = { id: nextId('workspace'), organization_id: org.id, name, description, currency: 'RUB', created_at: iso(new Date()) }
  t.workspaces.push(workspace)
  for (const { who, role } of team) {
    t.workspace_members.push({ id: nextId('member'), workspace_id: workspace.id, user_id: userOf(who.email).id, role, created_at: iso(new Date()), position_id: null, salary_minor: 0, hours_per_month: 165 })
  }
  return workspace.id
}

/** Sellers, orders in every status (the paid ones book their income) and a few expenses: the function `sales` of the backend seed. */
function sales(pid: string, customerIds: string[], catalog: { name: string; price: number }[]): void {
  const t = store.tables
  const sellerIds = ([['Olivia Hart', 'olivia.hart@demo-shop.example', 5], ['Marcus Lee', 'marcus.lee@demo-shop.example', 7.5], ['Nina Park', 'nina.park@demo-shop.example', 10]] as const).map(([name, email, pct]) => {
    const id = nextId('seller')
    t.sellers.push({ workspace_id: pid, id, name, email, phone: '', commission_percent: pct, active: true })
    return id
  })
  const statuses: OrderStatus[] = ['completed', 'paid', 'shipped', 'new', 'confirmed', 'cancelled', 'completed', 'paid', 'new', 'completed', 'shipped', 'paid']
  const today = new Date()
  const utcDay = (daysAgo: number) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - daysAgo)).toISOString().slice(0, 10)
  statuses.forEach((status, i) => {
    const items = Array.from({ length: (i % 3) + 1 }, (_, k) => catalog[(i + k) % catalog.length]!).map((p) => ({ product_id: null, name: p.name, quantity: (i % 4) + 1, unit_price: p.price }))
    const total = items.reduce((sum, l) => sum + Math.round(l.unit_price * 100) * l.quantity, 0)
    const on = utcDay((statuses.length - i) * 9)
    const number = `ORD-${String(i + 1).padStart(4, '0')}`
    const id = nextId('order')
    t.orders.push({ workspace_id: pid, id, number, status, currency: 'RUB', items, total_minor: total, customer_id: customerIds[i % customerIds.length] ?? null, seller_id: sellerIds[i % sellerIds.length]!, ordered_on: on, notes: '', created_at: iso(new Date()) })
    if ((PAID_STATUSES as readonly string[]).includes(status) && total > 0) {
      t.finance_entries.push({ workspace_id: pid, id: nextId('fe'), kind: 'income', amount_minor: total, currency: 'RUB', category: 'Sales', note: `Order ${number}`, occurred_on: on, order_id: id })
    }
  })
  const expenses: [string, string, number][] = [['Rent', 'Office rent', 90_000], ['Salaries', 'Team salaries', 240_000], ['Marketing', 'Ads', 30_000], ['Delivery', 'Courier service', 7_600], ['Rent', 'Office rent', 90_000]]
  expenses.forEach(([category, note, amount], i) => {
    t.finance_entries.push({ workspace_id: pid, id: nextId('fe'), kind: 'expense', amount_minor: amount, currency: 'RUB', category, note, occurred_on: utcDay(i * 25), order_id: null })
  })
}
