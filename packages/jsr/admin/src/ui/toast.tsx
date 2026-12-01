// The toaster of ui_kit (ui/toast.rs, `.ui-toast*`): a stack in the bottom-right corner whose newest toast is in front; hovering expands it. `useToast()` gives
// `success`, `info`, `error` and `show({ title, action })`. A toast dragged to the left goes away (the swipe of @lab/toast); its timer waits while it is dragged.
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useSwipeDismiss } from '@lab/toast/swipe'
import { tr } from '../host.ts'
import { AdminIcon } from './primitives.tsx'

type Kind = 'success' | 'info' | 'error' | 'warning'
interface ToastItem {
  id: number
  kind: Kind
  title: string
  action?: { label: string; onClick: () => void }
}
interface ToastApi {
  show: (t: { title: string; kind?: Kind; action?: ToastItem['action'] }) => void
  success: (title: string) => void
  info: (title: string) => void
  error: (title: string) => void
}
const ICON: Record<Kind, string> = { success: 'circle-check', info: 'info', error: 'circle-alert', warning: 'triangle-alert' }
const ToastContext = createContext<ToastApi>({ show: () => {}, success: () => {}, info: () => {}, error: () => {} })
export const useToast = () => useContext(ToastContext)

let seq = 0

function Toast({ item, index, front, offset, expanded, onHeight, onClose, onPause, onResume }: { item: ToastItem; index: number; front: number; offset: number; expanded: boolean; onHeight: (id: number, h: number) => void; onClose: () => void; onPause: () => void; onResume: () => void }) {
  const ref = useRef<HTMLElement | null>(null)
  const { ref: swipeRef, style: swipeStyle, ...swipe } = useSwipeDismiss({ onDismiss: onClose, onStart: onPause, onCancel: onResume })
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const h = el.offsetHeight
    if (h && h !== height) {
      setHeight(h)
      onHeight(item.id, h)
    }
  })
  const style = {
    '--toast-index': index,
    '--toast-height': `${height}px`,
    '--toast-frontmost-height': `${front}px`,
    '--toast-offset-y': `${offset}px`,
    '--toast-swipe-movement-x': '0px', // the swipe moves the toast with `translate`, not with these
    '--toast-swipe-movement-y': '0px',
    ...swipeStyle,
  } as CSSProperties
  return (
    <article ref={(el) => { ref.current = el; swipeRef(el) }} {...swipe} className="ui-toast" style={style} tabIndex={0} role={item.kind === 'error' ? 'alert' : 'status'} data-type={item.kind} data-testid="adm-toast"
      data-expanded={expanded ? '' : undefined} data-limited={index > 2 ? '' : undefined} data-measured={height > 0 ? '' : undefined}>
      <div className="ui-toast-content" data-behind={index > 0 && !expanded ? '' : undefined} data-expanded={expanded ? '' : undefined}>
        <span className={`ui-toast-icon ui-toast-icon-${item.kind}`}><AdminIcon name={ICON[item.kind]} /></span>
        <div className="ui-toast-body"><p className="ui-toast-title" data-testid="adm-toast-title">{item.title}</p></div>
        {item.action && (
          <button type="button" className="ui-button ui-button-outline ui-toast-action" data-testid="adm-toast-action" onClick={() => { item.action!.onClick(); onClose() }}>{item.action.label}</button>
        )}
        <button type="button" className="ui-button ui-button-ghost ui-toast-close" aria-label={tr('Close toast')} onClick={onClose}><AdminIcon name="x" /></button>
      </div>
    </article>
  )
}

export function Toaster({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const [heights, setHeights] = useState<Record<number, number>>({})
  const [hover, setHover] = useState(false)
  const timers = useRef(new Map<number, { handle?: number; until: number; left: number }>())
  const close = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id)?.handle)
    timers.current.delete(id)
    setItems((l) => l.filter((t) => t.id !== id))
  }, [])
  const arm = useCallback((id: number, ms: number) => {
    timers.current.set(id, { handle: window.setTimeout(() => close(id), ms), until: Date.now() + ms, left: ms })
  }, [close])
  const pause = (id: number) => {
    const t = timers.current.get(id)
    if (t?.handle === undefined) return
    window.clearTimeout(t.handle)
    timers.current.set(id, { until: 0, left: Math.max(0, t.until - Date.now()) })
  }
  const resume = (id: number) => {
    const t = timers.current.get(id)
    if (t && t.handle === undefined) arm(id, Math.max(1000, t.left))
  }
  const show = useCallback<ToastApi['show']>(({ title, kind = 'info', action }) => {
    const id = ++seq
    setItems((l) => [...l, { id, kind, title, action }])
    arm(id, action ? 8000 : 5000)
  }, [arm])
  const api: ToastApi = { show, success: (title) => show({ title, kind: 'success' }), info: (title) => show({ title, kind: 'info' }), error: (title) => show({ title, kind: 'error' }) }
  const ordered = [...items].reverse() // the newest is the front one (index 0)
  const front = heights[ordered[0]?.id ?? -1] ?? 0
  let offset = 0
  return (
    <ToastContext.Provider value={api}>
      {children}
      <section className="ui-toaster ui-toaster-bottom-right" role="region" aria-live="polite" aria-label={tr('Notifications')} tabIndex={-1} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} data-testid="adm-toaster">
        {ordered.map((t, i) => {
          const o = offset
          offset += heights[t.id] ?? 0
          return <Toast key={t.id} item={t} index={i} front={front} offset={o} expanded={hover} onHeight={(id, h) => setHeights((m) => (m[id] === h ? m : { ...m, [id]: h }))} onClose={() => close(t.id)} onPause={() => pause(t.id)} onResume={() => resume(t.id)} />
        })}
      </section>
    </ToastContext.Provider>
  )
}
