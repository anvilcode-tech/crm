// The text forms of a price book (legacy: modules/price_books/parse.rs), as pure functions. Messages are English texts shown through tr().
import type { BundleDiscount, PriceBookEntry, PriceTier } from '../../../shared/schemas'
import { tr } from '../../core/i18n'

/** An unsigned whole number as Rust's `parse::<uN>()` reads it: digits only (a leading `+` is allowed), within `max`. */
function uint(text: string, max: number): number | null {
  const t = text.trim()
  if (!/^\+?\d+$/.test(t)) return null
  const n = Number(t)
  return Number.isSafeInteger(n) && n <= max ? n : null
}
const U16 = 65_535
const U32 = 4_294_967_295
const U64 = Number.MAX_SAFE_INTEGER

const lines = (input: string) => input.split('\n').filter((l) => l.trim() !== '')
const fieldsOf = (line: string) => line.split('|').map((f) => f.trim())

/** `product_id | SKU | name | min_quantity:unit_price_minor, ...` one product per line. */
export function parseEntries(input: string): PriceBookEntry[] {
  return lines(input).map((line) => {
    const f = fieldsOf(line)
    if (f.length !== 4) throw new Error(tr('Product row must have four pipe-separated fields: {line}', { line }))
    const tiers: PriceTier[] = f[3]!.split(',').map((tier) => {
      const at = tier.trim().indexOf(':')
      if (at < 0) throw new Error(tr('Each tier needs min_quantity:unit_price_minor: {tier}', { tier }))
      const t = tier.trim()
      const quantity = t.slice(0, at)
      const price = t.slice(at + 1)
      const min_quantity = uint(quantity, U32)
      if (min_quantity === null) throw new Error(tr('Invalid tier quantity: {quantity}', { quantity }))
      const unit_price_minor = uint(price, U64)
      if (unit_price_minor === null) throw new Error(tr('Invalid minor-unit price: {price}', { price }))
      return { min_quantity, unit_price_minor }
    })
    return { product_id: f[0]!, sku: f[1]!, name: f[2]!, tiers }
  })
}

export const formatEntries = (entries: PriceBookEntry[]) => entries.map((e) => `${e.product_id} | ${e.sku} | ${e.name} | ${e.tiers.map((t) => `${t.min_quantity}:${t.unit_price_minor}`).join(',')}`).join('\n')

/** `bundle_id | name | product_id,product_id | discount_basis_points` one bundle per line. */
export function parseBundles(input: string): BundleDiscount[] {
  return lines(input).map((line) => {
    const f = fieldsOf(line)
    if (f.length !== 4) throw new Error(tr('Bundle row must have four pipe-separated fields: {line}', { line }))
    const discount_basis_points = uint(f[3]!, U16)
    if (discount_basis_points === null) throw new Error(tr('Invalid bundle discount in basis points: {value}', { value: f[3]! }))
    return { id: f[0]!, name: f[1]!, product_ids: f[2]!.split(',').map((p) => p.trim()), discount_basis_points }
  })
}

export const formatBundles = (bundles: BundleDiscount[]) => bundles.map((b) => `${b.id} | ${b.name} | ${b.product_ids.join(',')} | ${b.discount_basis_points}`).join('\n')

/** `product_id:quantity, product_id:quantity` for the quote calculator. */
export function parseQuantities(input: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const part of input.split(',').filter((p) => p.trim() !== '')) {
    const t = part.trim()
    const at = t.indexOf(':')
    if (at < 0) throw new Error(tr('Quantity needs product_id:quantity: {part}', { part }))
    const product_id = t.slice(0, at).trim()
    const quantity = uint(t.slice(at + 1), U32)
    if (quantity === null) throw new Error(tr('Invalid quantity for product {product_id}', { product_id }))
    if (product_id in out) throw new Error(tr('Enter the quantity for product {product_id} only once', { product_id }))
    out[product_id] = quantity
  }
  return out
}
