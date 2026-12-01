import { getLang } from '../../core/i18n'

// the money of a book is written the same way in every country of a language: US dollars as $, not US$
const locale = () => (getLang() === 'ru' ? 'ru-RU' : 'en-US')

/** An amount in hundredths of a currency unit (the prices of a book are fixed at two decimals for every currency): `USD 12.00` as the language writes it. */
export function formatMinor(amount: number, currency: string): string {
  const opts = { minimumFractionDigits: 2, maximumFractionDigits: 2 }
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency, ...opts }).format(amount / 100)
  } catch {
    return `${currency} ${new Intl.NumberFormat(locale(), opts).format(amount / 100)}`
  }
}
