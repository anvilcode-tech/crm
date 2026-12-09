/**
 * The small parts of the frame shared by the landing, the sign-in pages and the cabinet: the theme (light / dark / the system's), the EN | RU switch, the brand.
 */
import { getLang, LANGS, setLang, tr, useLang } from '@anvilcrm/web-sdk'
import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark' | 'system'
const THEME_KEY = 'anvilcrm.theme'
const subs = new Set<() => void>()
const media = () => globalThis.matchMedia?.('(prefers-color-scheme: dark)')

function saved(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY)
    return t === 'light' || t === 'dark' ? t : 'system'
  } catch {
    return 'system'
  }
}

let choice: Theme = saved()
const isDark = (t: Theme) => t === 'dark' || (t === 'system' && !!media()?.matches)

/** Puts the theme on the page (`.dark` on <html>) and keeps the choice. */
export function setTheme(t: Theme) {
  choice = t
  document.documentElement.classList.toggle('dark', isDark(t))
  document.documentElement.classList.toggle('light', t === 'light')
  try {
    if (t === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, t)
  } catch {
    // not kept
  }
  subs.forEach((s) => s())
}
media()?.addEventListener('change', () => choice === 'system' && setTheme('system'))

export const useTheme = () => useSyncExternalStore((cb) => (subs.add(cb), () => void subs.delete(cb)), () => choice)

// --- the text size: Small, Medium or Large for the whole page (the ui-kit sizes are in px, so the page is zoomed; kept in this browser) ----------------------
export type TextSize = 'small' | 'medium' | 'large'
export const TEXT_SIZES: TextSize[] = ['small', 'medium', 'large']
const TEXT_SIZE_KEY = 'anvilcrm.text-size'
const ZOOM: Record<TextSize, string> = { small: '0.9', medium: '', large: '1.125' }
const sizeSubs = new Set<() => void>()
let textSize: TextSize = (() => {
  try {
    const v = localStorage.getItem(TEXT_SIZE_KEY)
    return v === 'small' || v === 'large' ? v : 'medium'
  } catch {
    return 'medium'
  }
})()

export function setTextSize(size: TextSize) {
  textSize = size
  document.documentElement.style.zoom = ZOOM[size]
  document.documentElement.dataset.textSize = size
  try {
    if (size === 'medium') localStorage.removeItem(TEXT_SIZE_KEY)
    else localStorage.setItem(TEXT_SIZE_KEY, size)
  } catch {
    // not kept
  }
  sizeSubs.forEach((s) => s())
}
export const getTextSize = () => textSize
export const getTheme = () => choice
export const useTextSize = () => useSyncExternalStore((cb) => (sizeSubs.add(cb), () => void sizeSubs.delete(cb)), () => textSize)

export function ThemeToggle() {
  const dark = isDark(useTheme())
  const label = dark ? tr('Switch to the light theme') : tr('Switch to the dark theme')
  return (
    <button type="button" className="ui-button ui-button-ghost ui-button-icon" data-testid="theme-toggle" data-theme-active={dark ? 'dark' : 'light'} aria-label={label} title={label} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  )
}

export function LanguageSwitch() {
  const current = useLang()
  return (
    <div className="ac-lang" role="group" aria-label={tr('Language')} data-testid="language-switch">
      {LANGS.map((l) => (
        <button key={l} type="button" aria-pressed={l === current} data-testid={`lang-${l}`} onClick={() => l !== getLang() && setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

/** The mark and the name of the product. */
export function BrandMark() {
  return (
    <span className="ui-brand-mark" aria-hidden="true">
      A
    </span>
  )
}
