// Swipe to dismiss: a toast follows the finger (or the mouse) to the left; past a distance, or with a fast flick, it slides out and is removed, a short drag
// springs back. It moves the element with the CSS `translate` property, which adds to the `transform` and the enter animation of the service's stylesheet
// (stacked toasts keep their offset), and it sets `data-swiping` while dragged and `data-swipe-direction="left"` while it slides out.
import { useCallback, useRef, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'

export interface SwipeOptions {
  /** Called once the toast has slid out (remove it here). */
  onDismiss: () => void
  /** The drag starts (pause the auto-hide timer). */
  onStart?: () => void
  /** The drag ended with a spring back (resume the timer). */
  onCancel?: () => void
  /** The distance that dismisses, px; the default is 40% of the toast's width, at least 64 and at most 120 px. */
  threshold?: number
}

const SLOP = 8 // px before a move counts as a horizontal drag (a vertical move first leaves the page to scroll)
const FLICK = 0.5 // px per ms to the left: a flick dismisses even a short drag
const OUT_MS = 200
const BACK_MS = 250

/** Spread the result on the toast element: `<div {...swipe}>`. */
export function useSwipeDismiss({ onDismiss, onStart, onCancel, threshold }: SwipeOptions) {
  const ref = useRef<HTMLElement | null>(null)
  const st = useRef({ id: -1, x0: 0, y0: 0, dx: 0, dragging: false, ignored: false, last: [] as { t: number; x: number }[], dragged: 0, out: false })
  const cb = useRef({ onDismiss, onStart, onCancel })
  cb.current = { onDismiss, onStart, onCancel }

  const paint = (el: HTMLElement, dx: number, transition: string) => {
    el.style.transition = transition
    el.style.translate = dx ? `${dx}px 0` : ''
    el.style.opacity = dx < 0 ? String(Math.max(0.2, 1 + dx / (el.offsetWidth || 300))) : ''
  }

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const s = st.current
    if (s.out || (e.pointerType === 'mouse' && e.button !== 0)) return
    Object.assign(s, { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dragging: false, ignored: false, last: [{ t: e.timeStamp, x: e.clientX }] })
  }, [])

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const s = st.current
    const el = ref.current
    if (e.pointerId !== s.id || s.ignored || s.out || !el) return
    const dx = e.clientX - s.x0
    const dy = e.clientY - s.y0
    if (!s.dragging) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return
      if (Math.abs(dy) > Math.abs(dx)) {
        s.ignored = true // a vertical move: not ours
        return
      }
      s.dragging = true
      try { el.setPointerCapture(e.pointerId) } catch { /* the pointer is gone */ }
      el.dataset.swiping = ''
      el.style.userSelect = 'none'
      window.getSelection?.()?.removeAllRanges()
      cb.current.onStart?.()
    }
    s.dx = dx < 0 ? dx : dx / 6 // to the right it only resists
    s.last = [...s.last.filter((p) => e.timeStamp - p.t < 100), { t: e.timeStamp, x: e.clientX }]
    paint(el, s.dx, 'none')
  }, [])

  const end = useCallback((e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const s = st.current
    const el = ref.current
    if (e.pointerId !== s.id) return
    s.id = -1
    if (!s.dragging || !el) return
    s.dragging = false
    s.dragged = Date.now()
    delete el.dataset.swiping
    el.style.userSelect = ''
    const first = s.last[0]!
    const speed = (e.clientX - first.x) / Math.max(1, e.timeStamp - first.t)
    const limit = threshold ?? Math.min(120, Math.max(64, (el.offsetWidth || 300) * 0.4))
    if (!cancelled && (s.dx <= -limit || (speed <= -FLICK && s.dx < -SLOP))) {
      s.out = true
      el.dataset.swipeDirection = 'left'
      el.style.pointerEvents = 'none'
      el.style.transition = `translate ${OUT_MS}ms ease-out, opacity ${OUT_MS}ms ease-out`
      el.style.translate = `calc(-100% - 48px) 0`
      el.style.opacity = '0'
      window.setTimeout(() => cb.current.onDismiss(), OUT_MS)
    } else {
      paint(el, 0, `translate ${BACK_MS}ms cubic-bezier(.2,.9,.3,1.15), opacity ${BACK_MS}ms ease-out`)
      window.setTimeout(() => {
        if (!s.dragging && !s.out) el.style.transition = ''
      }, BACK_MS)
      cb.current.onCancel?.()
    }
  }, [threshold])

  const onPointerUp = useCallback((e: ReactPointerEvent<HTMLElement>) => end(e, false), [end])
  const onPointerCancel = useCallback((e: ReactPointerEvent<HTMLElement>) => end(e, true), [end])
  /** A click right after a drag (the pointer was released over the toast or its cross) is not a click. */
  const onClickCapture = useCallback((e: ReactMouseEvent<HTMLElement>) => {
    if (Date.now() - st.current.dragged < 300) {
      e.preventDefault()
      e.stopPropagation()
    }
  }, [])
  const setRef = useCallback((el: HTMLElement | null) => {
    ref.current = el
  }, [])

  return { ref: setRef, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture, style: SWIPE_STYLE }
}

/** The page still scrolls vertically over a toast; the horizontal move is the swipe's. */
const SWIPE_STYLE: CSSProperties = { touchAction: 'pan-y' }
