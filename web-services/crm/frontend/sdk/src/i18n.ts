/**
 * Translations: the English text is the key (`tr('Save')`), every module adds its own dictionaries. Values may hold `{name}` placeholders.
 * The language: the saved choice, else the browser's, else English.
 */
export type Dict = Record<string, string>
export type Lang = 'en' | 'ru'
export const LANGS: Lang[] = ['en', 'ru']

const LANG_KEY = 'anvilcrm.lang'
const dicts: Partial<Record<string, Dict>> = {}

function initialLang(): Lang {
  try {
    const saved = globalThis.localStorage?.getItem(LANG_KEY)
    if (saved && (LANGS as string[]).includes(saved)) return saved as Lang
  } catch {
    // no storage
  }
  const nav = globalThis.navigator?.language?.slice(0, 2)
  return nav && (LANGS as string[]).includes(nav) ? (nav as Lang) : 'en'
}

let lang: Lang = initialLang()

export function getLang(): Lang {
  return lang
}

/** Changes the language and reloads the page (every text is read again). */
export function setLang(next: Lang): void {
  lang = next
  try {
    globalThis.localStorage?.setItem(LANG_KEY, next)
  } catch {
    // no storage
  }
  globalThis.location?.reload()
}

/** The language of the page; it changes only with a reload, so this is a constant hook. */
export function useLang(): Lang {
  return lang
}

export function addTranslations(language: string, dict: Dict): void {
  dicts[language] = { ...dicts[language], ...dict }
}

/** The text in the current language (English is the key); nothing for nothing. */
export function tr(text: string | null | undefined, vars?: Record<string, string | number>): string {
  if (!text) return ''
  const t = (lang === 'en' ? undefined : dicts[lang]?.[text]) ?? text
  if (!vars) return t
  return t.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all))
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat(lang).format(n)
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(iso))
}
