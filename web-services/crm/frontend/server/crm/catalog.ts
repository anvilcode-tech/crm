// Products (legacy: crm/inventory) and price books with the deterministic quote calculation (crm/inventory/price_books.rs).
import { Hono } from 'hono'
import { PriceBookInput, ProductInput, QuoteRequest, STOCK_STATUSES, type AppliedBundle, type PriceBook, type PriceQuote, type Product, type QuoteLine } from '../../shared/schemas'
import type { Env } from '../app'
import { body, fail, isUint, notFound, trim, unreadable, type C } from './util'

export const products = new Hono<Env>()
export const priceBooks = new Hono<Env>()

function productFields(c: C, input: { name: string; sku: string; description: string; price: number; stock_status: string }): Omit<Product, 'id'> | Response {
  const name = trim(input.name)
  if (!name) return fail(c, 400, 'Name is required')
  const sku = trim(input.sku)
  if (!sku) return fail(c, 400, 'SKU is required')
  if (!Number.isFinite(input.price) || input.price < 0) return fail(c, 400, 'Price must be a nonnegative number')
  const stock = trim(input.stock_status).toLowerCase()
  if (!(STOCK_STATUSES as readonly string[]).includes(stock)) return fail(c, 400, `Stock status must be one of: ${STOCK_STATUSES.join(', ')}`)
  return { name, sku, description: trim(input.description), price: input.price, stock_status: stock as Product['stock_status'] }
}

products.get('/', async (c) => c.json(await c.var.repo.all('products')))
products.post('/', body(ProductInput), async (c) => {
  const f = productFields(c, c.req.valid('json'))
  if (f instanceof Response) return f
  return c.json(await c.var.repo.insert('products', 'product', f), 201)
})
products.get('/:id', async (c) => {
  const row = await c.var.repo.get('products', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Product')
})
products.put('/:id', body(ProductInput), async (c) => {
  const f = productFields(c, c.req.valid('json'))
  if (f instanceof Response) return f
  const row = await c.var.repo.update('products', c.req.param('id'), f)
  return row ? c.json(row) : notFound(c, 'Product')
})
products.delete('/:id', async (c) => ((await c.var.repo.remove('products', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Product')))

// --- price books ---------------------------------------------------------------------------------------------------------------------------
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Trims, checks and sorts a price book body; the error is the text of the 400. */
export function buildPriceBook(input: { name: string; currency: string; entries: PriceBook['entries']; bundles?: PriceBook['bundles'] }): Omit<PriceBook, 'id'> | string {
  const name = trim(input.name)
  if (!name) return 'Price book name is required'
  const currency = trim(input.currency).toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) return 'Currency must be a three-letter code'
  const entries = input.entries.map((e) => ({ ...e, tiers: e.tiers.map((t) => ({ ...t })) }))
  const bundles = (input.bundles ?? []).map((b) => ({ ...b, product_ids: [...b.product_ids] }))
  if (!entries.length) return 'A price book must contain at least one product entry'

  const productIds = new Set<string>()
  for (const e of entries) {
    e.product_id = trim(e.product_id)
    e.sku = trim(e.sku)
    e.name = trim(e.name)
    if (!e.product_id || !e.sku || !e.name) return 'Each product entry requires a product id, SKU, and name'
    if (productIds.has(e.product_id)) return `Duplicate product id: ${e.product_id}`
    productIds.add(e.product_id)
    if (!e.tiers.length || e.tiers[0]!.min_quantity !== 1) return `Product ${e.product_id} must have a first price tier starting at quantity 1`
    for (let i = 1; i < e.tiers.length; i++) if (e.tiers[i - 1]!.min_quantity >= e.tiers[i]!.min_quantity) return `Price tiers for product ${e.product_id} must have strictly increasing minimum quantities`
  }

  const bundleIds = new Set<string>()
  for (const b of bundles) {
    b.id = trim(b.id)
    b.name = trim(b.name)
    if (!b.id || !b.name) return 'Each bundle requires an id and a name'
    if (bundleIds.has(b.id)) return `Duplicate bundle id: ${b.id}`
    bundleIds.add(b.id)
    if (b.product_ids.length < 2 || b.product_ids.length > productIds.size) return `Bundle ${b.id} must contain at least two products`
    const seen = new Set<string>()
    b.product_ids = b.product_ids.map((p) => trim(p))
    for (const p of b.product_ids) {
      if (!productIds.has(p)) return `Bundle ${b.id} refers to unknown product ${p}`
      if (seen.has(p)) return `Bundle ${b.id} contains duplicate product ${p}`
      seen.add(p)
    }
    if (b.discount_basis_points > 10_000) return `Bundle ${b.id} discount cannot exceed 10,000 basis points`
  }
  entries.sort((a, b) => byText(a.product_id, b.product_id))
  bundles.sort((a, b) => byText(a.id, b.id))
  return { name, currency, entries, bundles }
}

const RANGE = 'Quote amount exceeds supported range'

/** A quote without floating point arithmetic or dependence on the order of the input: the highest tier whose minimum quantity is met, then the bundles in ascending id order (a unit
 *  belongs to one bundle at most); a percentage discount is rounded down to the hundredth. */
export function calculateQuote(book: PriceBook, quantities: Record<string, number>): PriceQuote | string {
  const ids = Object.keys(quantities).sort(byText)
  if (!ids.length) return 'A quote must contain at least one product quantity'
  const entries = new Map(book.entries.map((e) => [e.product_id, e]))
  for (const id of ids) {
    if (quantities[id]! === 0) return `Quantity for product ${id} must be positive`
    if (!entries.has(id)) return `Unknown product id: ${id}`
  }

  const remaining = new Map(ids.map((id) => [id, quantities[id]!]))
  const prices = new Map<string, bigint>()
  const lines: QuoteLine[] = []
  let subtotal = 0n
  for (const id of ids) {
    const quantity = quantities[id]!
    const entry = entries.get(id)!
    const tier = entry.tiers.filter((t) => t.min_quantity <= quantity).reduce<(typeof entry.tiers)[number] | null>((best, t) => (!best || t.min_quantity > best.min_quantity ? t : best), null)
    if (!tier) return `No price tier applies to product ${id}`
    const line = BigInt(tier.unit_price_minor) * BigInt(quantity)
    subtotal += line
    if (line > MAX_SAFE || subtotal > MAX_SAFE) return RANGE
    prices.set(id, BigInt(tier.unit_price_minor))
    lines.push({ product_id: id, name: entry.name, quantity, unit_price_minor: tier.unit_price_minor, line_total_minor: Number(line) })
  }

  const discounts: AppliedBundle[] = []
  let totalDiscount = 0n
  for (const bundle of [...book.bundles].sort((a, b) => byText(a.id, b.id))) {
    const occurrences = Math.min(...bundle.product_ids.map((p) => remaining.get(p) ?? 0))
    if (occurrences === 0 || bundle.discount_basis_points === 0) continue
    const unit = bundle.product_ids.reduce((s, p) => s + (prices.get(p) ?? 0n), 0n)
    const discount = (unit * BigInt(occurrences) * BigInt(bundle.discount_basis_points)) / 10_000n
    if (discount > MAX_SAFE) return RANGE
    totalDiscount += discount
    if (totalDiscount > MAX_SAFE) return RANGE
    for (const p of bundle.product_ids) if (remaining.has(p)) remaining.set(p, remaining.get(p)! - occurrences)
    discounts.push({ bundle_id: bundle.id, bundle_name: bundle.name, occurrences, discount_minor: Number(discount) })
  }
  if (subtotal < totalDiscount) return 'Bundle discounts exceed the quote subtotal'
  return {
    price_book_id: book.id,
    currency: book.currency,
    lines,
    subtotal_minor: Number(subtotal),
    bundle_discounts: discounts,
    total_discount_minor: Number(totalDiscount),
    total_minor: Number(subtotal - totalDiscount),
  }
}

/** A tier price or a quantity must be a whole number that is not negative (the legacy `u32` / `u64`). */
const readable = (input: { entries: PriceBook['entries']; bundles?: PriceBook['bundles'] }) =>
  input.entries.every((e) => e.tiers.every((t) => isUint(t.min_quantity) && t.min_quantity <= 4_294_967_295 && isUint(t.unit_price_minor))) && (input.bundles ?? []).every((b) => isUint(b.discount_basis_points) && b.discount_basis_points <= 65_535)

priceBooks.get('/', async (c) => c.json(await c.var.repo.all('price_books')))

priceBooks.post('/', body(PriceBookInput), async (c) => {
  const input = c.req.valid('json')
  if (!readable(input)) return unreadable(c)
  const book = buildPriceBook(input)
  if (typeof book === 'string') return fail(c, 400, book)
  return c.json(await c.var.repo.insert('price_books', 'pb', book), 201)
})

priceBooks.get('/:id', async (c) => {
  const row = await c.var.repo.get('price_books', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Price book')
})

priceBooks.put('/:id', body(PriceBookInput), async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.get('price_books', id))) return notFound(c, 'Price book')
  const input = c.req.valid('json')
  if (!readable(input)) return unreadable(c)
  const book = buildPriceBook(input)
  if (typeof book === 'string') return fail(c, 400, book)
  return c.json(await c.var.repo.update('price_books', id, book))
})

priceBooks.delete('/:id', async (c) => ((await c.var.repo.remove('price_books', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Price book')))

priceBooks.post('/:id/quote', body(QuoteRequest), async (c) => {
  const book = await c.var.repo.get('price_books', c.req.param('id'))
  if (!book) return notFound(c, 'Price book')
  const { quantities } = c.req.valid('json')
  if (!Object.values(quantities).every((q) => isUint(q) && q <= 4_294_967_295)) return unreadable(c)
  const quote = calculateQuote(book, quantities)
  return typeof quote === 'string' ? fail(c, 400, quote) : c.json(quote)
})
