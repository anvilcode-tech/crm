// Quotes and documents (legacy: crm/documents): quote totals are computed, a quote with documents cannot be deleted.
import { Hono } from 'hono'
import { DOCUMENT_STATUSES, DocumentCreate, DocumentUpdate, QUOTE_STATUSES, QuoteCreate, QuotePatch, QuoteReplace, type CrmDocument, type Quote, type QuoteLineItem } from '../../shared/schemas'
import type { Env } from '../app'
import { body, bytes, fail, isUint, notFound, orNull, quoteEmail, trim, unreadable, uuid } from './util'

export const documents = new Hono<Env>()

const MAX_LINE_ITEMS = 100
const MAX_TEXT_LENGTH = 20_000
const MAX_QUANTITY = 1_000_000
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)

function lineItems(items: QuoteLineItem[]): { items: QuoteLineItem[]; total: number } | string {
  if (!items.length || items.length > MAX_LINE_ITEMS) return `A quote must contain between 1 and ${MAX_LINE_ITEMS} line items`
  let total = 0n
  const out: QuoteLineItem[] = []
  for (const item of items) {
    const description = trim(item.description)
    if (!description || bytes(description) > 500) return 'Each line item needs a description of at most 500 characters'
    if (item.quantity === 0 || item.quantity > MAX_QUANTITY) return `Line item quantity must be between 1 and ${MAX_QUANTITY}`
    if (BigInt(item.unit_price_minor) > MAX_SAFE) return 'Line item price exceeds the supported amount'
    total += BigInt(item.unit_price_minor) * BigInt(item.quantity)
    if (total > MAX_SAFE) return 'Quote total exceeds the supported amount'
    out.push({ description, quantity: item.quantity, unit_price_minor: item.unit_price_minor })
  }
  return { items: out, total: Number(total) }
}

interface QuoteBody {
  customer_name: string
  customer_email: string
  currency: string
  line_items: QuoteLineItem[]
  valid_until?: string | null
  notes?: string | null
}

function quoteFields(input: QuoteBody): Pick<Quote, 'customer_name' | 'customer_email' | 'currency' | 'line_items' | 'total_minor' | 'valid_until' | 'notes'> | string {
  const name = trim(input.customer_name)
  const email = trim(input.customer_email)
  const currency = trim(input.currency).toUpperCase()
  if (!name || bytes(name) > 200) return 'Customer name is required and must be at most 200 characters'
  if (bytes(email) > 320 || !quoteEmail(email)) return 'A valid customer email address of at most 320 characters is required'
  if (!/^[A-Z]{3}$/.test(currency)) return 'Currency must be a three-letter ISO currency code'
  const li = lineItems(input.line_items)
  if (typeof li === 'string') return li
  const valid = orNull(input.valid_until)
  if (valid && bytes(valid) > 100) return 'Quote validity text must be at most 100 characters'
  const notes = orNull(input.notes)
  if (notes && bytes(notes) > 4_000) return 'Quote notes must be at most 4000 characters'
  return { customer_name: name, customer_email: email, currency, line_items: li.items, total_minor: li.total, valid_until: valid, notes }
}

/** The numbers of a quote body must be whole and not negative (the legacy `u32` / `u64`). */
const readable = (items: QuoteLineItem[]) => items.every((i) => isUint(i.quantity) && i.quantity <= 4_294_967_295 && isUint(i.unit_price_minor))
const quoteStatus = (s: string) => (QUOTE_STATUSES as readonly string[]).includes(trim(s)) ? (trim(s) as Quote['status']) : null
const statusError = (list: readonly string[]) => `Status must be one of: ${list.join(', ')}`

// quotes are declared before `/:id`
documents.get('/quotes', async (c) => c.json(await c.var.repo.all('quotes')))

documents.post('/quotes', body(QuoteCreate), async (c) => {
  const input = c.req.valid('json')
  if (!readable(input.line_items)) return unreadable(c)
  const f = quoteFields(input)
  if (typeof f === 'string') return fail(c, 400, f)
  return c.json(await c.var.repo.insert('quotes', 'quote', { ...f, quote_number: `Q-${uuid().slice(0, 8).toUpperCase()}`, status: 'Draft' }), 201)
})

documents.get('/quotes/:id', async (c) => {
  const row = await c.var.repo.get('quotes', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Quote')
})

/** Replaces every editable field; the quote number is kept. */
documents.put('/quotes/:id', body(QuoteReplace), async (c) => {
  const input = c.req.valid('json')
  if (!readable(input.line_items)) return unreadable(c)
  const status = quoteStatus(input.status)
  if (!status) return fail(c, 400, statusError(QUOTE_STATUSES))
  const f = quoteFields(input)
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('quotes', c.req.param('id'), { ...f, status })
  return row ? c.json(row) : notFound(c, 'Quote')
})

documents.patch('/quotes/:id', body(QuotePatch), async (c) => {
  const status = quoteStatus(c.req.valid('json').status)
  if (!status) return fail(c, 400, statusError(QUOTE_STATUSES))
  const row = await c.var.repo.update('quotes', c.req.param('id'), { status })
  return row ? c.json(row) : notFound(c, 'Quote')
})

/** Refuses to delete a quote that still has documents attached to it. */
documents.delete('/quotes/:id', async (c) => {
  const id = c.req.param('id')
  if ((await c.var.repo.all('documents')).some((d) => d.quote_id === id)) return fail(c, 400, 'Delete the documents linked to this quote first')
  return (await c.var.repo.remove('quotes', id)) ? c.body(null, 204) : notFound(c, 'Quote')
})

// --- documents ----------------------------------------------------------------------------------------------------------------------------
function textFields(title: string, content: string): { title: string; content: string } | string {
  const [t, body] = [trim(title), trim(content)]
  if (!t || bytes(t) > 200) return 'Document title is required and must be at most 200 characters'
  if (!body || bytes(body) > MAX_TEXT_LENGTH) return `Document content is required and must be at most ${MAX_TEXT_LENGTH} characters`
  return { title: t, content: body }
}

documents.get('/', async (c) => c.json(await c.var.repo.all('documents')))

documents.post('/', body(DocumentCreate), async (c) => {
  const input = c.req.valid('json')
  const f = textFields(input.title, input.content)
  if (typeof f === 'string') return fail(c, 400, f)
  const quoteId = orNull(input.quote_id)
  if (quoteId && !(await c.var.repo.get('quotes', quoteId))) return fail(c, 400, 'The linked quote does not exist')
  return c.json(await c.var.repo.insert('documents', 'doc', { quote_id: quoteId, ...f, status: 'Draft' }), 201)
})

documents.get('/:id', async (c) => {
  const row = await c.var.repo.get('documents', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Document')
})

documents.patch('/:id', body(DocumentUpdate), async (c) => {
  const input = c.req.valid('json')
  const f = textFields(input.title, input.content)
  if (typeof f === 'string') return fail(c, 400, f)
  const status = trim(input.status)
  if (!(DOCUMENT_STATUSES as readonly string[]).includes(status)) return fail(c, 400, statusError(DOCUMENT_STATUSES))
  const row = await c.var.repo.update('documents', c.req.param('id'), { ...f, status: status as CrmDocument['status'] })
  return row ? c.json(row) : notFound(c, 'Document')
})

documents.delete('/:id', async (c) => ((await c.var.repo.remove('documents', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Document')))
