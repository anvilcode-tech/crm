// Contacts (legacy: crm/directory) with the filtered, sorted, paged search, and accounts with the people of each (crm/directory/accounts).
import { Hono } from 'hono'
import { AccountContactInput, AccountInput, ContactInput, CONTACT_SORTS, type CompanyCount, type Contact, type ContactPage } from '../../shared/schemas'
import type { Env } from '../app'
import { body, fail, notFound, trim, validEmail } from './util'

export const contacts = new Hono<Env>()
export const accounts = new Hono<Env>()

const DEFAULT_PER_PAGE = 25
const MAX_PER_PAGE = 100
const MAX_FACET_COMPANIES = 200

const sortKey = (c: Contact, field: string) => (field === 'email' ? c.email : field === 'company' ? c.company : field === 'title' ? c.title : c.name).toLowerCase()
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

interface Query {
  q?: string
  company?: string
  sort?: string
  order?: string
  page?: number
  per_page?: number
}

/** Filters, sorts and slices `all`. Unknown sort fields fall back to the name, the page is clamped into range and `per_page` is kept between 1 and 100. */
export function buildPage(all: Contact[], query: Query): ContactPage {
  const totalAll = all.length
  const withTitle = all.filter((c) => trim(c.title)).length
  const companies = new Set(all.map((c) => trim(c.company).toLowerCase()).filter(Boolean))

  const needle = trim(query.q).toLowerCase()
  const searched = all.filter((c) => !needle || [c.name, c.email, c.company, c.title].some((f) => f.toLowerCase().includes(needle)))

  // the facet counts ignore the company filter
  const counts: CompanyCount[] = []
  for (const c of searched) {
    const name = trim(c.company)
    if (!name) continue
    const hit = counts.find((e) => e.name.toLowerCase() === name.toLowerCase())
    if (hit) hit.count += 1
    else counts.push({ name, count: 1 })
  }
  counts.sort((a, b) => b.count - a.count || cmp(a.name.toLowerCase(), b.name.toLowerCase()))
  counts.length = Math.min(counts.length, MAX_FACET_COMPANIES)

  const wanted = trim(query.company)
  const matching = searched.filter((c) => !wanted || trim(c.company).toLowerCase() === wanted.toLowerCase())

  const field = (CONTACT_SORTS as readonly string[]).includes(query.sort ?? '') ? (query.sort as (typeof CONTACT_SORTS)[number]) : 'name'
  const descending = query.order === 'desc'
  matching.sort((a, b) => {
    const order = cmp(sortKey(a, field), sortKey(b, field)) || cmp(a.name.toLowerCase(), b.name.toLowerCase()) || cmp(a.id, b.id)
    return descending ? -order : order
  })

  const total = matching.length
  const perPage = Math.min(MAX_PER_PAGE, Math.max(1, query.per_page ?? DEFAULT_PER_PAGE))
  const pages = Math.max(1, Math.ceil(total / perPage))
  const page = Math.min(pages, Math.max(1, query.page ?? 1))
  return {
    items: matching.slice((page - 1) * perPage, page * perPage),
    total,
    page,
    per_page: perPage,
    pages,
    sort: field,
    order: descending ? 'desc' : 'asc',
    companies: counts,
    total_all: totalAll,
    company_count: companies.size,
    with_title: withTitle,
  }
}

const int = (v: string | undefined) => {
  const n = Number.parseInt(v ?? '', 10)
  return Number.isNaN(n) || !/^\d+$/.test(v ?? '') ? undefined : n
}

function contactFields(input: { name: string; email: string; company?: string | null; title?: string | null }): Omit<Contact, 'id'> | string {
  const name = trim(input.name)
  const email = trim(input.email)
  if (!name) return 'Name is required'
  if (!validEmail(email)) return 'A valid email address is required'
  return { name, email, company: trim(input.company), title: trim(input.title) }
}

contacts.get('/', async (c) => c.json(await c.var.repo.all('contacts')))

// declared before `/:id`
contacts.get('/search', async (c) => {
  const q = c.req.query()
  return c.json(buildPage(await c.var.repo.all('contacts'), { q: q.q, company: q.company, sort: q.sort, order: q.order, page: int(q.page), per_page: int(q.per_page) }))
})

contacts.post('/', body(ContactInput), async (c) => {
  const f = contactFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  return c.json(await c.var.repo.insert('contacts', 'contact', f), 201)
})

contacts.get('/:id', async (c) => {
  const row = await c.var.repo.get('contacts', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Contact')
})

contacts.put('/:id', body(ContactInput), async (c) => {
  const f = contactFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('contacts', c.req.param('id'), f)
  return row ? c.json(row) : notFound(c, 'Contact')
})

contacts.delete('/:id', async (c) => ((await c.var.repo.remove('contacts', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Contact')))

// --- accounts -----------------------------------------------------------------------------------------------------------------------------
function accountFields(input: { name: string; industry?: string | null; website?: string | null; phone?: string | null }) {
  const name = trim(input.name)
  if (!name) return 'Account name is required'
  return { name, industry: trim(input.industry), website: trim(input.website), phone: trim(input.phone) }
}

accounts.get('/', async (c) => c.json(await c.var.repo.all('accounts')))

accounts.post('/', body(AccountInput), async (c) => {
  const f = accountFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  return c.json(await c.var.repo.insert('accounts', 'account', f), 201)
})

accounts.get('/:id', async (c) => {
  const row = await c.var.repo.get('accounts', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Account')
})

accounts.put('/:id', body(AccountInput), async (c) => {
  const f = accountFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('accounts', c.req.param('id'), f)
  return row ? c.json(row) : notFound(c, 'Account')
})

/** Deletes the account and the people that belong to it. */
accounts.delete('/:id', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('accounts', id))) return notFound(c, 'Account')
  await c.var.repo.removeWhere('account_contacts', 'account_id', id)
  await c.var.repo.remove('accounts', id)
  return c.body(null, 204)
})

accounts.get('/:id/contacts', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('accounts', id))) return notFound(c, 'Account')
  return c.json(await c.var.repo.where('account_contacts', 'account_id', id))
})

accounts.post('/:id/contacts', body(AccountContactInput), async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('accounts', id))) return notFound(c, 'Account')
  const input = c.req.valid('json')
  const name = trim(input.name)
  if (!name) return fail(c, 400, 'Contact name is required')
  const email = trim(input.email)
  if (!validEmail(email)) return fail(c, 400, 'A valid email address is required')
  return c.json(await c.var.repo.insert('account_contacts', 'ac', { account_id: id, name, email, title: trim(input.title), phone: trim(input.phone) }), 201)
})

accounts.delete('/:id/contacts/:contactId', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('accounts', id))) return notFound(c, 'Account')
  const contact = await c.var.repo.get('account_contacts', c.req.param('contactId'))
  if (!contact || contact.account_id !== id) return notFound(c, 'Account contact')
  await c.var.repo.remove('account_contacts', contact.id)
  return c.body(null, 204)
})
