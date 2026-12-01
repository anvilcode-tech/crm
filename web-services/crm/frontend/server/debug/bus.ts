// The trace bus: every layer of the fake backend (routes, store, mail) writes events here.
// Plain TypeScript, no browser APIs. A real backend would send the same events over SSE.

export type Layer = 'browser' | 'http' | 'server' | 'db' | 'mail'

export interface TraceEvent {
  id: string
  t: number // epoch ms
  layer: Layer
  kind: string // click | submit | nav | request | route | step | query | send ...
  name: string // short human label
  node?: string // id of a node of the app spec this event belongs to
  reqId?: string // correlates browser fetch + server + db + mail events of one request
  cause?: string // id of the user action that started the request
  from?: string // spec node that produced the event, when it is not the route itself (a middleware)
  dur?: number // ms
  status?: number | 'ok' | 'error'
  data?: unknown
}

/** What a request carries from the middleware down to the store and the mailer. */
export interface Ctx {
  reqId?: string
  cause?: string
  from?: string
}

type Listener = (e: TraceEvent) => void

let seq = 0
const listeners = new Set<Listener>()

export const bus = {
  emit(e: Omit<TraceEvent, 'id' | 't'> & { t?: number }): TraceEvent {
    const ev: TraceEvent = { id: `s${++seq}`, t: Date.now(), ...e }
    for (const l of listeners) l(ev)
    return ev
  },
  subscribe(l: Listener): () => void {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
