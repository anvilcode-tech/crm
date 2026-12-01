// @lab/toast: the toasts of every service. A store with `toast(...)` callable from anywhere, the `<Toasts />` host and swipe to dismiss (a toast dragged to the left
// goes away, see swipe.ts). The app gives its `tr` and picks the markup its stylesheet is written for, so the look of every service stays its own:
//   'card'  `.toaster` > `.toast.toast--<kind>` > `.toast__content` (`.toast__title`, `.toast__description`) + `.toast__close` (realplan, stockone, mobile-parts, anvilcode)
//   'icon'  `section.toasts` > `.toast.<kind>` > `.toast-icon`, `.toast-body` (`.toast-title`, `.toast-desc`) + `.toast-x` (teamfind, after shadcn's sonner)
//   'plain' `.<prefix>-toasts` > `.<prefix>-toast` with a `strong` title and a `span` description; a click closes it (crm)
// Test ids stay what the services had: `toast` on every toast; `toasts` on the plain host; `toast-title` / `toast-description` in the icon markup.
import { useSyncExternalStore, type ReactNode } from 'react'
import { createToastStore, type ToastItem, type ToastKind, type ToastStore } from './store.ts'
import { useSwipeDismiss } from './swipe.ts'

export { createToastStore, useSwipeDismiss }
export type { ToastItem, ToastKind, ToastStore }
export type { ShowOptions } from './store.ts'
export type { SwipeOptions } from './swipe.ts'

export type ToastVariant = 'card' | 'icon' | 'plain'
export interface ToastsConfig {
  /** The app's translation: an English text in, the current language out. */
  tr: (text: string) => string
  variant?: ToastVariant
  /** The class prefix of the 'plain' markup (`crm` gives `.crm-toasts` / `.crm-toast`). */
  prefix?: string
  /** The default time a toast stays, ms. */
  ms?: number
}

export function createToasts({ tr, variant = 'card', prefix = 'app', ms = 4500 }: ToastsConfig) {
  const store = createToastStore(ms)

  /** A message in the corner. The title is an English text shown in the current language; the description is shown as it is (translate it at the call). */
  function toast(title: string, kind: ToastKind = 'error', description = '') {
    return store.show({ title: tr(title), kind, description })
  }
  const toastOk = (title: string, description = '') => toast(title, 'success', description)
  /** A failed call: the title says what failed, the description is the English error of the server in the current language. */
  const toastFail = (title: string, e: unknown) => toast(title, 'error', tr(e instanceof Error ? e.message : String(e)))
  /** Dev only (the in-page tests reset the app between tests): drops every toast at once instead of waiting for them to fade. */
  const clearToasts = () => store.clear()

  function Toasts() {
    const items = useSyncExternalStore(store.subscribe, store.get, store.get)
    const list = items.map((t) => <SwipeToast key={t.id} item={t} store={store} tr={tr} variant={variant} prefix={prefix} />)
    if (variant === 'plain')
      return <div className={`${prefix}-toasts`} aria-live="polite" data-testid="toasts">{list}</div>
    if (variant === 'icon')
      return <section className="toasts" role="region" aria-label="Notifications">{list}</section>
    return <div className="toaster" role="region" aria-label={tr('Notifications')}>{list}</div>
  }

  return { toast, toastOk, toastFail, clearToasts, Toasts, store, show: store.show, dismiss: store.dismiss }
}

const ICON: Record<ToastKind, ReactNode> = {
  success: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>,
  error: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.2v.1" /></svg>,
}

function SwipeToast({ item: t, store, tr, variant, prefix }: { item: ToastItem; store: ToastStore; tr: (s: string) => string; variant: ToastVariant; prefix: string }) {
  const close = () => store.dismiss(t.id)
  const swipe = useSwipeDismiss({ onDismiss: close, onStart: () => store.pause(t.id), onCancel: () => store.resume(t.id) })
  if (variant === 'plain')
    return (
      <div {...swipe} className={`${prefix}-toast`} role={t.kind === 'error' ? 'alert' : 'status'} data-kind={t.kind} data-testid="toast" onClick={close}>
        <strong>{t.title}</strong>
        {t.description && <span>{t.description}</span>}
      </div>
    )
  if (variant === 'icon')
    return (
      <div {...swipe} className={`toast ${t.kind}`} role="alert" data-testid="toast" data-kind={t.kind}>
        <span className="toast-icon">{ICON[t.kind]}</span>
        <div className="toast-body">
          <div className="toast-title" data-testid="toast-title">{t.title}</div>
          {t.description && <div className="toast-desc" data-testid="toast-description">{t.description}</div>}
        </div>
        <button type="button" className="toast-x" aria-label={tr('Close')} onClick={close}>×</button>
      </div>
    )
  return (
    <div {...swipe} className={`toast toast--${t.kind}`} data-testid="toast" data-kind={t.kind} role="alert">
      <div className="toast__content">
        <p className="toast__title">{t.title}</p>
        <p className="toast__description">{t.description}</p>
      </div>
      <button className="toast__close" title={tr('Close')} aria-label={tr('Close')} onClick={close}>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </button>
    </div>
  )
}
