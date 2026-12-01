// What the shared UI needs from the app that uses it: the translation of an English text (`tr`) and the Intl locale of the page. An app calls `configureUi` once
// at start (before the first render); without it the texts stay English and the locale is the one of the browser.
export type UiTr = (english: string, args?: Record<string, string | number>) => string

export interface UiHost {
  /** The text in the language of the page; `{name}` placeholders are filled from `args`. */
  tr: UiTr
  /** The Intl locale of the page ("en-US", "ru-RU"). */
  locale: () => string
}

const fill: UiTr = (text, args) => (args ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in args ? String(args[k]) : m)) : text)
let host: UiHost = { tr: fill, locale: () => (typeof navigator === 'undefined' ? 'en-US' : navigator.language) }

export function configureUi(h: Partial<UiHost>) {
  host = { ...host, ...h }
}
export const tr: UiTr = (english, args) => host.tr(english, args)
export const locale = () => host.locale()
