// The demo data. The accounts are the demo login of the dev environments (user@mail.com / pass, admin@mail.com / admin); the CRM content is the one of the legacy seed
// (legacy/web-services/crm/backend/src/crm/seed.rs: a thousand deterministic contacts, leads in every stage, tasks, products, tickets, accounts) plus a few rows of every
// other collection (account contacts, price books, quotes, documents, automation rules, wiki articles, comments with a mention and the notifications they made).
import { ensureDefaultRoles, scheduledTask } from '@lab/admin-server'
import type { Contact, Lead, Task } from '../../shared/schemas'
import { adminTables, clear, nextId, store, type UserRow } from './store'
import { COMPANIES, FIRST_NAMES, LAST_NAMES, TITLES } from './seed-words'

export const DEMO = { email: 'user@mail.com', password: 'pass', name: 'Demo User' }
export const ADMIN = { email: 'admin@mail.com', password: 'admin', name: 'Demo Admin' }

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

function user(email: string, password: string, name: string, roleNames = ['user']): UserRow {
  const row: UserRow = { id: nextId('u'), name, email, active: true, createdAt: Date.now(), passwordHash: `h:${password}`, roleNames, locale: null }
  store.tables.users.push(row)
  return row
}

/** Makes every table from nothing: the roles of the admin, the demo accounts and the CRM content. */
export function seed(): void {
  clear()
  const t = store.tables
  ensureDefaultRoles(adminTables(), nextId)
  user(DEMO.email, DEMO.password, DEMO.name)
  user(ADMIN.email, ADMIN.password, ADMIN.name, ['admin', 'user'])
  t.system_tasks.push(
    scheduledTask(nextId, { name: 'Expired sessions cleanup', description: 'Removes the sessions that were not used for a month.', handler: 'sessions.cleanup', payload: {}, ranMinutesAgo: 40, runs: 336 }),
  )

  // contacts: a thousand, deterministic, so lists have real pagination, sorting and filtering
  for (const c of demoContacts(CONTACT_COUNT)) t.contacts.push({ ...c, id: nextId('contact') })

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
    t.leads.push({ id: nextId('lead'), name, company, email: `${slug(name)}@${slug(company)}.example`, status, qualification_score: score, outcome_reason: reason })
  }

  // accounts and the people of some of them
  const accounts: [string, string, string, string][] = [
    ['Hooli', 'Technology', 'https://hooli.example', '+1 415 555 0101'],
    ['Globex', 'Manufacturing', 'https://globex.example', '+1 212 555 0102'],
    ['Initech', 'Software', 'https://initech.example', '+1 512 555 0103'],
    ['Stark Industries', 'Defense', 'https://stark.example', '+1 310 555 0104'],
    ['Wonka Foods', 'Food & Beverage', 'https://wonka.example', '+44 20 5550 0105'],
    ['Pied Piper', 'Technology', 'https://piedpiper.example', '+1 650 555 0106'],
    ['Wayne Enterprises', 'Conglomerate', 'https://wayne.example', '+1 718 555 0107'],
    ['Umbrella Health', 'Healthcare', 'https://umbrella.example', '+49 30 5550 0108'],
  ]
  const accountIds = accounts.map(([name, industry, website, phone]) => {
    const id = nextId('account')
    t.accounts.push({ id, name, industry, website, phone })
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
    t.account_contacts.push({ id: nextId('ac'), account_id: accountIds[i]!, name, email: `${slug(name)}@${slug(accounts[i]![0])}.example`, title, phone })
  }

  // tasks, with a running-free history: one finished timer and one reminder
  const today = new Date()
  const tasks: [string, Task['priority'], Task['status'], string][] = [
    ['Call Dana about the pilot', 'high', 'todo', 'Alex'],
    ['Prepare the Globex proposal', 'high', 'in_progress', 'Sam'],
    ['Send the onboarding checklist', 'medium', 'todo', 'Alex'],
    ['Review Q4 pipeline', 'medium', 'in_progress', 'Priya'],
    ['Update the pricing sheet', 'low', 'todo', 'Sam'],
    ['Follow up with Stark Industries', 'high', 'todo', 'Priya'],
    ['Clean duplicate contacts', 'low', 'done', 'Alex'],
    ['Draft the renewal quote', 'medium', 'done', 'Sam'],
    ['Schedule the product demo', 'medium', 'todo', 'Alex'],
    ['Collect testimonials', 'low', 'in_progress', 'Priya'],
  ]
  tasks.forEach(([title, priority, status, assignee], i) => {
    t.tasks.push({ id: nextId('t'), title, description: null, due_date: ymd(addDays(today, i + 1)), priority, assignee, status })
  })
  const nowSec = Math.floor(Date.now() / 1000)
  const second = t.tasks[1]!
  t.time_entries.push({ id: nextId('te'), task_id: second.id, started_at: nowSec - 7200, stopped_at: nowSec - 5400, duration_seconds: 1800 })
  t.reminders.push({ id: nextId('rem'), task_id: t.tasks[0]!.id, message: 'Ask about the budget owner before the call', created_at: nowSec - 3600, dismissed_at: null })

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
    const row = { id: nextId('product'), name, sku, description: `${name} from the AnvilCode CRM catalog.`, price, stock_status }
    t.products.push(row)
    return row
  })
  const entry = (i: number, tiers: [number, number][]) => ({ product_id: productRows[i]!.id, sku: productRows[i]!.sku, name: productRows[i]!.name, tiers: tiers.map(([min_quantity, unit_price_minor]) => ({ min_quantity, unit_price_minor })) })
  t.price_books.push(
    {
      id: nextId('pb'), name: 'Standard 2026', currency: 'USD',
      entries: [entry(1, [[1, 9900], [10, 8900], [50, 7900]]), entry(2, [[1, 24900], [5, 22900]]), entry(5, [[1, 49000]])].sort((a, b) => (a.product_id < b.product_id ? -1 : 1)),
      bundles: [{ id: 'bundle-team-business', name: 'Team and business plans', product_ids: [productRows[1]!.id, productRows[2]!.id].sort(), discount_basis_points: 1000 }],
    },
    { id: nextId('pb'), name: 'Merchandise', currency: 'EUR', entries: [entry(6, [[1, 1200], [20, 950]]), entry(7, [[1, 4500]]), entry(8, [[1, 600], [10, 450]])].sort((a, b) => (a.product_id < b.product_id ? -1 : 1)), bundles: [] },
  )

  // quotes and documents
  const quote = (customer: string, email: string, currency: string, items: [string, number, number][], status: 'Draft' | 'Sent' | 'Accepted' | 'Declined' | 'Expired', number: string, notes: string | null) => {
    const line_items = items.map(([description, quantity, unit_price_minor]) => ({ description, quantity, unit_price_minor }))
    const row = { id: nextId('quote'), quote_number: number, customer_name: customer, customer_email: email, currency, line_items, total_minor: line_items.reduce((s, l) => s + l.quantity * l.unit_price_minor, 0), status, valid_until: '30 days', notes }
    t.quotes.push(row)
    return row
  }
  const q1 = quote('Globex', 'hank.scorpio@globex.example', 'USD', [['Team plan, 25 seats', 25, 9900], ['Onboarding workshop', 1, 125000]], 'Sent', 'Q-1A2B3C4D', 'Pricing holds until the end of the quarter.')
  quote('Hooli', 'gavin.belson@hooli.example', 'USD', [['Business plan, 100 seats', 100, 24900]], 'Draft', 'Q-5E6F7A8B', null)
  quote('Wayne Enterprises', 'finance@wayne.example', 'EUR', [['Priority support', 12, 49000], ['Data migration', 1, 340000]], 'Accepted', 'Q-9C0D1E2F', 'Billed yearly.')
  t.documents.push(
    { id: nextId('doc'), quote_id: q1.id, title: 'Globex master services agreement', content: 'Draft of the agreement for the Globex pilot.\nThe terms follow the quote.', status: 'Draft' },
    { id: nextId('doc'), quote_id: null, title: 'Onboarding checklist', content: '1. Create the workspace.\n2. Invite the team.\n3. Import the contacts.', status: 'Final' },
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
  for (const [title, description, priority, status] of tickets) t.tickets.push({ id: nextId('ticket'), title, description, priority, status })

  // automation rules
  t.rules.push(
    { id: nextId('rule'), name: 'Escalate hot leads', condition: { field: 'qualification_score', operator: 'greater_than', value: '80' }, action: { kind: 'create_task', value: 'Call the lead today' }, enabled: true },
    { id: nextId('rule'), name: 'Qualify warm leads', condition: { field: 'qualification_score', operator: 'greater_than', value: '60' }, action: { kind: 'set_lead_status', value: 'Qualified' }, enabled: false },
    { id: nextId('rule'), name: 'Route new leads to Alex', condition: { field: 'lead_status', operator: 'equals', value: 'New' }, action: { kind: 'assign_owner', value: 'Alex' }, enabled: false },
  )

  // the wiki, the comments and the notifications (the comment of the admin mentions `user`, the handle of the demo account)
  const stamp = (m: number) => minutesAgo(m)
  t.articles.push(
    { id: nextId('article'), title: 'How we qualify a lead', summary: 'The three questions to ask before a lead moves to Qualified.', body: 'Budget, authority and timing.\n\nAsk about all three on the first call and write the answers into the lead.', author_id: 'admin', author_name: ADMIN.name, updated_at: stamp(60 * 24 * 3) },
    { id: nextId('article'), title: 'Support response times', summary: 'What we promise customers and how we measure it.', body: 'High priority tickets get a first answer within one hour, medium within four, low within a day.', author_id: 'admin', author_name: ADMIN.name, updated_at: stamp(60 * 24) },
    { id: nextId('article'), title: 'Quote checklist', summary: 'Check these before a quote leaves the building.', body: 'Currency, validity, line items and the customer address. Link the contract document to the quote.', author_id: 'user', author_name: DEMO.name, updated_at: stamp(120) },
  )
  const firstTask = t.tasks[0]!
  const comment = (entity_type: 'task' | 'contact' | 'deal', entity_id: string, author: [string, string], body: string, mentions: string[], minutes: number) => {
    const row = { id: nextId('comment'), entity_type, entity_id, author_id: author[0], author_name: author[1], body, mentions, created_at: stamp(minutes) }
    t.comments.push(row)
    return row
  }
  const c1 = comment('task', firstTask.id, ['admin', ADMIN.name], '@user please check the budget before this call.', ['user'], 90)
  comment('task', firstTask.id, ['user', DEMO.name], 'Will do, thanks @admin.', ['admin'], 45)
  comment('deal', t.leads[6]!.id, ['user', DEMO.name], 'Legal is reviewing the terms.', [], 20)
  t.notifications.push(
    { id: nextId('notif'), user_id: 'user', actor_id: 'admin', actor_name: ADMIN.name, kind: 'mention', message: `${ADMIN.name} mentioned you in a comment`, entity_type: 'task', entity_id: firstTask.id, comment_id: c1.id, read: false, created_at: stamp(90) },
    { id: nextId('notif'), user_id: 'admin', actor_id: 'user', actor_name: DEMO.name, kind: 'mention', message: `${DEMO.name} mentioned you in a comment`, entity_type: 'task', entity_id: firstTask.id, comment_id: t.comments[1]!.id, read: true, created_at: stamp(45) },
  )
}
