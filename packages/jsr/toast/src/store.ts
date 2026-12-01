// The toast list: a store outside React (`toast(...)` works from anywhere: a mutation's onError, a plain function), read by the host with useSyncExternalStore.
// Every toast hides by itself after its time; the timer pauses while the toast is dragged and goes on with what was left.

export type ToastKind = 'error' | 'success'
export interface ToastItem {
  id: number
  title: string
  description?: string
  kind: ToastKind
}
export interface ShowOptions {
  title: string
  description?: string
  kind?: ToastKind
  /** How long it stays, ms (the store's default otherwise). */
  ms?: number
}

export function createToastStore(defaultMs = 4500) {
  let list: ToastItem[] = []
  let seq = 0
  const listeners = new Set<() => void>()
  const timers = new Map<number, { handle: number | undefined; until: number; left: number }>()
  const emit = () => listeners.forEach((l) => l())

  function dismiss(id: number) {
    const t = timers.get(id)
    if (t) window.clearTimeout(t.handle)
    timers.delete(id)
    if (!list.some((x) => x.id === id)) return
    list = list.filter((x) => x.id !== id)
    emit()
  }
  function arm(id: number, ms: number) {
    timers.set(id, { handle: window.setTimeout(() => dismiss(id), ms), until: Date.now() + ms, left: ms })
  }
  return {
    show({ title, description, kind = 'error', ms = defaultMs }: ShowOptions): number {
      const id = ++seq
      list = [...list, { id, title, description, kind }]
      emit()
      arm(id, ms)
      return id
    },
    dismiss,
    /** Stop the auto-hide timer (the toast is being dragged). */
    pause(id: number) {
      const t = timers.get(id)
      if (!t || t.handle === undefined) return
      window.clearTimeout(t.handle)
      timers.set(id, { handle: undefined, until: 0, left: Math.max(0, t.until - Date.now()) })
    },
    /** Go on with the time that was left (at least a second, so a toast let go is still readable). */
    resume(id: number) {
      const t = timers.get(id)
      if (!t || t.handle !== undefined) return
      arm(id, Math.max(1000, t.left))
    },
    /** Drops every toast at once (the in-page tests reset the app between tests). */
    clear() {
      timers.forEach((t) => window.clearTimeout(t.handle))
      timers.clear()
      list = []
      emit()
    },
    subscribe(cb: () => void) {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    get: () => list,
  }
}
export type ToastStore = ReturnType<typeof createToastStore>
