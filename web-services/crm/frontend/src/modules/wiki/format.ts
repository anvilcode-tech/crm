import { intlLocale } from '../../core/i18n'

/** An instant of the API (ISO 8601) the way the language writes it: "Nov 12, 2026, 3:04 PM". */
export const fmtStamp = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(d)
}
