// Day helpers of the date field and the calendar. A day is a string YYYY-MM-DD in local time (the key of a day in a URL or a form); labels come from Intl in the
// locale of the page (`configureUi`), so there are no month or weekday tables to translate.
import { locale } from './host'

export const pad = (n: number) => String(n).padStart(2, '0')
/** The local calendar day of a Date as YYYY-MM-DD. */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** YYYY-MM-DD -> the local midnight of that day. */
export const parseYmd = (s: string) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d)
}
export const today = () => ymd(new Date())
export const addDays = (s: string, n: number) => {
  const d = parseYmd(s)
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n))
}
/** A month later (or earlier), the day of the month kept up to the 28th so that it exists in every month. */
export const addMonths = (s: string, n: number) => {
  const d = parseYmd(s)
  return ymd(new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), 28)))
}
/** Monday of the week of a day. */
export const weekStart = (s: string) => addDays(s, -((parseYmd(s).getDay() + 6) % 7))

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Mon, Tue, ... (index 0 = Monday) through Intl. 2024-01-01 is a Monday. */
export const weekdayName = (i: number) => new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(new Date(2024, 0, 1 + i)).replace('.', '')
/** The month on its own (standalone form), short (Jan). */
export const monthShortName = (m0: number) => cap(new Intl.DateTimeFormat(locale(), { month: 'short' }).format(new Date(2024, m0, 1)).replace('.', ''))
/** "November 2026" with a capital (the title of the calendar): the month first, then the year, in every language. */
export const monthYearTitle = (y: number, m0: number) => {
  const parts = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).formatToParts(new Date(y, m0, 1))
  return cap(['month', 'year'].map((t) => parts.find((p) => p.type === t)?.value ?? '').join(' '))
}
/** "Nov 12, 2026": the value of a date field. */
export const fieldDateLabel = (s: string) => new Intl.DateTimeFormat(locale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(parseYmd(s))
/** "Thursday, November 12, 2026": the spoken name of a day cell. */
export const fullDateLabel = (s: string) => new Intl.DateTimeFormat(locale(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(parseYmd(s))
