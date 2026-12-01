// Money of the quotes: prices are typed in major units ("12.50") and travel as minor units (hundredths), the same for every currency (port of the legacy parse_minor / format_money).
import type { QuoteLineItem } from '../../../shared/schemas'

/** "12.50", "12.5", "12", ".5" -> hundredths; anything else (a third decimal, letters, a sign, an empty text) is null. */
export function parseMinor(input: string): number | null {
  const text = input.trim()
  const [whole = '', fraction = ''] = text.split('.', 2)
  if (text.split('.').length > 2) return null
  if (!whole && !fraction) return null
  if (fraction.length > 2 || !/^\d*$/.test(whole) || !/^\d*$/.test(fraction)) return null
  const minor = Number(whole || '0') * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(minor) ? minor : null
}

export const formatDecimal = (minor: number) => `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`
export const formatMoney = (minor: number, currency: string) => `${currency} ${formatDecimal(minor)}`
export const lineTotal = (item: QuoteLineItem) => item.unit_price_minor * item.quantity
