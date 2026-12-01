// What the shared admin needs from the app it runs in. Each prototype calls `configureAdmin({...})` once, before the first admin page renders (its `src/admin-setup.ts`);
// everything else of the admin (components, pages, styles, routes) is the same in every service. The names are the ones of the real apps' own modules, so the setup
// is a list of re-exports: the translation function, the language of the person, the one fetch of the cabinet with its bearer token, the account language setting.

export type AdminLang = 'en' | 'ru'
export type TrArgs = Record<string, string | number>

/** The cabinet's fetch: every call names the spec node that makes it (`from`). `query` is a plain object. */
export type AdminFetch = <T>(method: string, path: string, opts: { from: string; body?: unknown; query?: object }) => Promise<T>

export interface AdminHost {
  /** The text in the current language (English is the key). */
  tr: (english: string | null | undefined, args?: TrArgs) => string
  /** The current language of the page; a component that reads it renders again when it changes. */
  useLang: () => string
  /** A visitor's language (the cookie), used when nobody is signed in. */
  saveVisitorLang: (l: AdminLang) => void
  /** The language of the signed-in account (`choose` saves it on the account). */
  useLocale: () => { choose: (l: AdminLang) => void }
  api: AdminFetch
  /** The error class `api` throws (a `status` and the server's message). */
  ApiError: new (...args: never[]) => Error & { status: number; body: { error?: unknown } }
  getToken: () => string | null
  setToken: (t: string | null) => void
  /** The key of localStorage that keeps the palette (light / dark), e.g. `teamfind.admin.theme`. */
  themeKey: string
}

let host: AdminHost | null = null

/** Call once at the start of the app. */
export function configureAdmin(h: AdminHost) {
  host = h
}
export function adminHost(): AdminHost {
  if (!host) throw new Error('configureAdmin() was not called: the admin has no host app yet')
  return host
}

/** The translation of the admin: it asks the host at the moment of use, so a language switch is seen at once. Before `configureAdmin` it leaves the English text. */
export const tr: AdminHost['tr'] = (english, args) => {
  if (!host) return english ? (args ? english.replace(/\{(\w+)\}/g, (m, k: string) => (k in args ? String(args[k]) : m)) : english) : ''
  return host.tr(english, args)
}
export const useLang = () => adminHost().useLang()
export const useLocale = () => adminHost().useLocale()
export const saveVisitorLang = (l: AdminLang) => adminHost().saveVisitorLang(l)
export const getToken = () => adminHost().getToken()
export const setToken = (t: string | null) => adminHost().setToken(t)
export const api: AdminFetch = (method, path, opts) => adminHost().api(method, path, opts)
/** `instanceof` that works before and after the host is set. */
export const isApiError = (e: unknown): e is Error & { status: number; body: { error?: unknown } } => !!host && e instanceof host.ApiError
export const themeKey = () => adminHost().themeKey
