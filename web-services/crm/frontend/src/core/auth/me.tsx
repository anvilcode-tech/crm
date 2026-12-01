// The signed-in person, the language and the theme.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import type { Me, Theme } from '../../../shared/schemas'
import { LANGS, saveVisitorLang, setLang, toLang, tr, useLang, type Lang } from '../i18n'
import { api, ApiError, getToken, setToken } from '../api'

/** The person of the session (GET /crm/me); a 401 drops the token. The language kept on the account wins over the browser's. */
export function useMe() {
  const token = getToken()
  return useQuery({
    queryKey: ['me', token],
    enabled: !!token,
    queryFn: async () => {
      try {
        const me = await api<Me>('GET', '/crm/me', { from: 'screen.me' })
        if (me.locale) setLang(toLang(me.locale))
        return me
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setToken(null)
        throw e
      }
    },
  })
}

/** The interface language of the account (`PUT /auth/preferences`, the same route as the other services); `system` = detect automatically (clears the setting). */
export const savePreferences = (locale: Lang | 'system', from = 'form.settings') => api<{ ok: true }>('PUT', '/auth/preferences', { from, body: { locale } })

/** The languages the operator offers (`GET /api/locales`, the `LOCALES` of the backend); both until the answer is there. */
export function useLocales(): Lang[] {
  const q = useQuery({ queryKey: ['locales'], queryFn: () => api<{ locales: string[] }>('GET', '/locales', { from: 'menu.user' }), staleTime: 300_000 })
  const offered = q.data?.locales.filter((l): l is Lang => (LANGS as readonly string[]).includes(l))
  return offered?.length ? offered : [...LANGS]
}

/** EN | RU. The whole interface switches at once; a signed-in person saves it to the account, a visitor gets the cookie `lang`. Shown only when there is a choice. */
export function LanguageSwitch() {
  const current = useLang()
  const qc = useQueryClient()
  const offered = useLocales()
  const pick = (l: Lang) => {
    if (l === current) return
    if (getToken()) {
      setLang(l)
      void savePreferences(l, 'menu.user').then(() => qc.invalidateQueries({ queryKey: ['me'] }))
    } else saveVisitorLang(l)
  }
  if (offered.length < 2) return null
  return (
    <div className="crm-lang" role="group" aria-label={tr('Language')} data-testid="language-switch">
      {offered.map((l) => (
        <button key={l} type="button" aria-pressed={l === current} data-testid={`lang-${l}`} onClick={() => pick(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

// --- the theme: the system setting, Light or Dark (the `dark` / `light` class of <html>, index.html sets it before the first paint) ---------------
const THEME_KEY = 'crm-theme'
const themeSubs = new Set<() => void>()
const stored = (): Theme => {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}
let choice: Theme = stored()
const isDark = (c: Theme) => c === 'dark' || (c === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)

export function setTheme(c: Theme) {
  choice = c
  const root = document.documentElement
  root.classList.toggle('dark', isDark(c))
  root.classList.toggle('light', c === 'light')
  try {
    if (c === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, c)
  } catch {
    /* not kept */
  }
  themeSubs.forEach((s) => s())
}
export const useTheme = () => useSyncExternalStore((cb) => (themeSubs.add(cb), () => themeSubs.delete(cb)), () => choice)

export function ThemeToggle() {
  const dark = isDark(useTheme())
  const label = dark ? tr('Switch to the light theme') : tr('Switch to the dark theme')
  return (
    <button type="button" className="ui-button ui-button-ghost ui-button-icon" data-testid="theme-toggle" data-theme-active={dark ? 'dark' : 'light'} aria-label={label} title={label} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  )
}
