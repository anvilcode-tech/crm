// The application shell of ui_kit (ui/shell.rs): the sidebar column and, beside it, the floating top bar (breadcrumbs on the left, actions on the right), the page
// and the footer. On a phone the sidebar is an off-canvas drawer. Also the theme toggle and the language switch of the top bar.
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { getToken, saveVisitorLang, themeKey, tr, useLang, useLocale, type AdminLang as Lang } from '../host.ts'
import { AdminIcon, Button, cx } from './primitives.tsx'

/** The keys of localStorage: the host gives the theme one (`<service>.admin.theme`), the sidebar one is made from it. */
const THEME_KEY = () => themeKey()
const SIDEBAR_KEY = () => themeKey().replace(/theme$/, 'sidebar')
const MOBILE_MAX = 800

const read = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* private window: the choice is not kept */ } }
const isMobile = () => window.innerWidth <= MOBILE_MAX

// the theme: `dark` / `light` forces the palette on the admin root, none follows the operating system
let theme: 'dark' | 'light' | null | undefined
const getTheme = (): 'dark' | 'light' | null => {
  if (theme === undefined) theme = read(THEME_KEY()) === 'dark' ? 'dark' : read(THEME_KEY()) === 'light' ? 'light' : null
  return theme
}
const themeSubs = new Set<() => void>()
const subscribeTheme = (cb: () => void) => (themeSubs.add(cb), () => themeSubs.delete(cb))
/** Dev only: the in-page tests (suite/) reset the app without reloading, so the choice of the palette is dropped through this. */
if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
  ;(window as unknown as { __labResetAdminTheme?: () => void }).__labResetAdminTheme = () => {
    theme = null
    try { localStorage.removeItem(THEME_KEY()) } catch { /* ignore */ }
    themeSubs.forEach((s) => s())
  }
}
export const useAdminTheme = () => useSyncExternalStore(subscribeTheme, getTheme)
const prefersDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false

/** The root of every admin page: `.adm` scopes the whole stylesheet (src/admin/admin.css), the theme class sits here. */
export function AdminRoot({ children }: { children: ReactNode }) {
  const t = useAdminTheme()
  return <div className={cx('adm', t)} data-testid="adm-root" data-theme={t ?? 'system'}>{children}</div>
}

export function ThemeToggle() {
  const t = useAdminTheme()
  const dark = t ? t === 'dark' : prefersDark()
  return (
    <Button variant="ghost" size="icon" aria-label={dark ? tr('Light palette') : tr('Dark palette')} title={dark ? tr('Switch to light palette') : tr('Switch to dark palette')} data-testid="adm-theme"
      onClick={() => { theme = dark ? 'light' : 'dark'; write(THEME_KEY(), theme); themeSubs.forEach((s) => s()) }}>
      <AdminIcon name={dark ? 'sun' : 'moon'} size={18} />
    </Button>
  )
}

/** The language switch (the languages of the prototype: EN and RU): a signed-in person changes the language of the account, a visitor gets the cookie. */
export function LocaleSwitch() {
  const lang = useLang()
  const { choose } = useLocale()
  const pick = (l: Lang) => { if (l === lang) return; if (getToken()) choose(l); else saveVisitorLang(l) }
  return (
    <div className="ui-locale-toggle" role="group" aria-label={tr('Language')} title={tr('Switch language')} data-testid="adm-locale">
      {(['en', 'ru'] as Lang[]).map((l) => (
        <button key={l} type="button" className="ui-locale-option" aria-pressed={l === lang} data-testid={`adm-locale-${l}`} onClick={() => pick(l)}>{l.toUpperCase()}</button>
      ))}
    </div>
  )
}

export function AppShell({ sidebar, header, actions, children }: { sidebar: ReactNode; header: ReactNode; actions: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => !isMobile() && read(SIDEBAR_KEY()) !== '0')
  const toggle = () => {
    const next = !open
    setOpen(next)
    if (!isMobile()) write(SIDEBAR_KEY(), next ? '1' : '0')
  }
  return (
    <div className="ui-shell" data-sidebar={open ? 'open' : 'closed'} data-testid="adm-shell">
      <div className="ui-shell-scrim" onClick={() => setOpen(false)} />
      <div className="ui-shell-aside" onClick={(e) => { if (isMobile() && (e.target as HTMLElement).closest('a')) setOpen(false) }}>{sidebar}</div>
      <div className="ui-shell-body">
        <header className="ui-shell-header">
          <button type="button" className="ui-button ui-button-ghost ui-button-icon ui-shell-trigger" aria-label={tr('Show or hide the menu')} aria-expanded={open} data-testid="adm-sidebar-toggle" onClick={toggle}>
            <AdminIcon name="panel-left" size={18} />
          </button>
          <div className="ui-shell-header-start">{header}</div>
          <div className="ui-shell-header-actions">{actions}</div>
        </header>
        <main className="ui-shell-content">{children}</main>
        <div className="ui-shell-footer" />
      </div>
    </div>
  )
}
