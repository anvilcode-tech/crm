// The language of the interface (EN | RU), like the real service: English is the source and the key (`tr('Save')`), the Russian texts are
// in dictionaries next to the code (ru.ts, ported once from the legacy service, and one ru.<module>.ts per module of the cabinet for the new texts; the later one wins). A plural entry is keyed by the English plural form and holds `one|few|many` (trPlural).
//
// Which language: the setting of the account when someone is signed in (users.locale, saved from the header or the profile), else the
// cookie `lang` of a visitor; Spanish (ES is offered by the profile, there is no dictionary) falls back to English. setLang re-renders the
// whole app (the router is keyed by the language, src/main.tsx) and the data is asked again in that language (`accept-language`).
import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { ADMIN_RU } from '@lab/admin/ru' // the Russian texts of the shared admin (../../packages/jsr/admin); the app's own texts win
import { RU_PORTED } from './ru'
import { RU_SHELL } from './ru.shell'
import { RU_SALES } from './ru.sales'
import { RU_DIRECTORY } from './ru.directory'
import { RU_WORK } from './ru.work'
import { RU_CATALOG } from './ru.catalog'
import { RU_DOCS } from './ru.docs'
import { RU_SUPPORT } from './ru.support'
import { RU_TEAM } from './ru.team'
import { RU_SAAS } from './ru.saas'
import { RU_PEOPLE } from './ru.people'
import { RU_PROJECTS } from './ru.projects'
import { RU_AUTOMATION } from './ru.automation'

export type Lang = 'en' | 'ru'
export const LANGS: readonly Lang[] = ['en', 'ru']

const RU: Record<string, string> = { ...ADMIN_RU, ...RU_PORTED, ...RU_SHELL, ...RU_SALES, ...RU_DIRECTORY, ...RU_WORK, ...RU_CATALOG, ...RU_DOCS, ...RU_SUPPORT, ...RU_TEAM, ...RU_SAAS, ...RU_PEOPLE, ...RU_PROJECTS, ...RU_AUTOMATION }
/** The Russian text of a key whatever the language of the page is: the headings and stages of an imported file can be in either. */
export const inRussian = (key: string): string => RU[key] ?? ''

// A text with a value in it ("Status must be one of: New, Won") has a pattern entry ("Status must be one of: {list}"): the words are translated, the value is kept.
const PATTERNS = Object.entries(RU)
  .filter(([k]) => /\{\w+\}/.test(k) && !k.startsWith('{'))
  .map(([k, v]) => {
    const names: string[] = []
    const re = new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_, n: string) => (names.push(n), '(.+?)')) + '$')
    return { re, names, v }
  })
const viaPattern = (text: string): string | undefined => {
  for (const p of PATTERNS) {
    const m = p.re.exec(text)
    if (m) return p.v.replace(/\{(\w+)\}/g, (x, n: string) => (p.names.includes(n) ? (m[p.names.indexOf(n) + 1] ?? x) : x))
  }
  return undefined
}

export const toLang = (v: string | null | undefined): Lang => (v === 'ru' ? 'ru' : 'en')
/** The default language of the site: DEFAULT_LANG of the frontend container (nginx puts it into the page as window.__DEFAULT_LANG__), English where nothing is injected (staging, local). */
const siteLang = (): Lang => toLang((window as { __DEFAULT_LANG__?: string }).__DEFAULT_LANG__)
/** The language of a visitor: the cookie `lang`, else the language of the browser (what the server reads from `Accept-Language`), else the default of the site (English unless the server says otherwise); after a log out the interface goes back to it. */
export const visitorLang = (): Lang => {
  const cookie = /(?:^|; )lang=(en|ru)/.exec(document.cookie)?.[1]
  if (cookie) return toLang(cookie)
  const browser = (navigator.languages?.length ? navigator.languages : [navigator.language]).map((l) => l?.slice(0, 2).toLowerCase()).find((l) => l === 'en' || l === 'ru')
  return browser ? toLang(browser) : siteLang()
}

let current: Lang = visitorLang()
const subs = new Set<() => void>()
document.documentElement.lang = current

export const getLang = () => current

// What the app does once the language changed (asks its data again in that language): the change waits for it, so the screen is switched in one soft step.
let afterLang: () => Promise<unknown> | void = () => undefined
export const onLangChanged = (fn: () => Promise<unknown> | void) => { afterLang = fn }

/**
 * Switches the language the way teamfind does: the page dims at once (`lang-switching` on <html>, no transition), the new texts are drawn under the veil and the
 * data is asked again in the new language (so nothing changes a moment later), then the veil goes away with a transition (styles/main.css). Only the opacity moves,
 * so it is also used when the system asks for less motion (there the fade is shorter, see the CSS).
 */
export function setLang(l: Lang) {
  if (l === current) return
  const root = document.documentElement
  root.classList.add('lang-switching')
  current = l
  root.lang = l
  flushSync(() => subs.forEach((s) => s()))
  const wait = Promise.race([Promise.resolve(afterLang()), new Promise((r) => setTimeout(r, 1500))])
  void wait.then(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => root.classList.remove('lang-switching'), 60))))
}

/** The current language; a component that reads it renders again when it changes. */
export const useLang = () => useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), getLang)

/** A visitor's choice is the cookie `lang` (what the real service reads after the account). */
export function saveVisitorLang(l: Lang) {
  document.cookie = `lang=${l}; path=/; max-age=31536000; samesite=lax`
  setLang(l)
}

const fill = (text: string, args?: Record<string, string | number>) =>
  args ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in args ? String(args[k]) : m)) : text

/** The text in the current language; `{name}` placeholders are filled from `args`. An English text without a Russian entry stays English. */
export function tr(english: string | null | undefined, args?: Record<string, string | number>): string {
  if (!english) return ''
  return fill(current === 'ru' ? (RU[english] ?? viaPattern(english) ?? english) : english, args)
}

/** A count: `one` for 1 and `other` (the key of the Russian `one|few|many`) for the rest, with `{n}` filled. */
export function trPlural(one: string, other: string, n: number, args?: Record<string, string | number>): string {
  const all = { n, ...args }
  if (current !== 'ru') return fill(n === 1 ? one : other, all)
  const forms = (RU[other] ?? RU[one])?.split('|')
  if (!forms || forms.length < 3) return fill(n === 1 ? (RU[one] ?? one) : (RU[other] ?? other), all)
  const m10 = n % 10, m100 = n % 100
  const form = m10 === 1 && m100 !== 11 ? forms[0] : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? forms[1] : forms[2]
  return fill(form!, all)
}

/** Every English key that has a Russian text (the dev check of missing keys reads it). */
export const hasRussian = (english: string) => english in RU

/** A calendar date ("2026-10-01") the way the language writes it (Oct 1, 2026 in English, the day first in Russian). */
export const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat(current === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'))

/** The locale of Intl for the current language. */
export const intlLocale = () => (current === 'ru' ? 'ru-RU' : 'en-GB')
/** A number with the separators of the language: 100,000 / 100 000. */
export const fmtNumber = (n: number) => new Intl.NumberFormat(current === 'ru' ? 'ru-RU' : 'en-US').format(n)
/** An amount kept in minor units (kopecks, cents) in the currency of the workspace: `fmtMoney(123450, 'RUB')` = `1 234,50 ₽` / `RUB 1,234.50`. */
export const fmtMoney = (minor: number, currency: string) => {
  try {
    return new Intl.NumberFormat(current === 'ru' ? 'ru-RU' : 'en-US', { style: 'currency', currency, minimumFractionDigits: 2 }).format(minor / 100)
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`
  }
}
