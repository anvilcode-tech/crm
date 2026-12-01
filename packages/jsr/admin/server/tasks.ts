// The system tasks of the admin back office, simulated in the page (the real ones are `packages/system_tasks`): handlers, a run with steps and progress,
// a scheduler tick for the due tasks, the curated actions, and a change event the Tasks page listens to (the counterpart of the realtime websocket).
// No browser API is needed to run: the events go out as a DOM event only when the page has one (`globalThis.dispatchEvent`).
// `createTaskEngine(host)` makes one engine for an app; the app adds its own handlers (`registerHandler`) and curated actions (`registerAction`).
import type { AdminBackendHost, TaskRow, TaskSchedule } from './types.ts'

export class TaskError extends Error {
  constructor(
    public status: 400 | 403 | 404 | 409,
    message: string,
  ) {
    super(message)
  }
}

export interface HandlerInfo {
  name: string
  description: string
  /** The group the task is listed under (Maintenance, Mail, Data, Deploy, Demo, ...). */
  category: string
  /** Why tasks of this handler cannot run here (null: they can); the Tasks page greys them out with it. */
  disabled: string | null
}
export interface ActionSpec {
  name: string
  title: string
  /** The group the action card is listed under; the default is the category of its handler. */
  category?: string
  description: string
  confirm: string
  dangerous: boolean
  payload: unknown
}

const iso = (ms = Date.now()) => new Date(ms).toISOString()

// --- cron (5 fields, UTC) ------------------------------------------------------------------------------------------------------------
const RANGES: [number, number][] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]]
function parseField(text: string, [lo, hi]: [number, number], what: string): Set<number> {
  const out = new Set<number>()
  for (const part of text.split(',')) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part)
    if (!m) throw new TaskError(400, `bad cron expression: invalid ${what} \`${part}\``)
    const step = m[2] ? Number(m[2]) : 1
    let a = lo
    let b = hi
    if (m[1] !== '*') {
      const [x, y] = m[1]!.split('-')
      a = Number(x)
      b = y === undefined ? (m[2] ? hi : a) : Number(y)
    }
    if (step < 1 || a < lo || b > hi || a > b) throw new TaskError(400, `bad cron expression: ${what} out of range \`${part}\``)
    for (let v = a; v <= b; v += step) out.add(v)
  }
  return out
}
/** The next minute after `from` that the expression names (UTC); a day of the month and a weekday both have to fit when both are restricted... like cron, either fits. */
export function cronNext(expr: string, from: number): number {
  const fields = expr.trim().split(/\s+/)
  if (fields.length !== 5) throw new TaskError(400, 'bad cron expression: expected 5 fields (minute hour day month weekday)')
  const names = ['minute', 'hour', 'day of the month', 'month', 'weekday']
  const sets = fields.map((f, i) => parseField(f, RANGES[i]!, names[i]!))
  const domAny = fields[2] === '*'
  const dowAny = fields[4] === '*'
  const t = new Date(Math.floor(from / 60_000) * 60_000 + 60_000)
  for (let i = 0; i < 366 * 24 * 60; i++, t.setTime(t.getTime() + 60_000)) {
    if (!sets[0]!.has(t.getUTCMinutes()) || !sets[1]!.has(t.getUTCHours()) || !sets[3]!.has(t.getUTCMonth() + 1)) continue
    const dom = sets[2]!.has(t.getUTCDate())
    const dow = sets[4]!.has(t.getUTCDay())
    if (domAny || dowAny ? dom && dow : dom || dow) return t.getTime()
  }
  throw new TaskError(400, 'cron has no next run: nothing in a year')
}

function validateSchedule(s: TaskSchedule | null) {
  if (s?.type === 'interval' && !(s.value >= 1)) throw new TaskError(400, 'interval must be at least 1 second')
  if (s?.type === 'delay' && !(s.value >= 0)) throw new TaskError(400, 'delay must be 0 or more seconds')
  if (s?.type === 'cron') cronNext(s.value, Date.now())
}
const firstRun = (s: TaskSchedule | null, from: number): number =>
  !s || s.type === 'interval' ? from : s.type === 'delay' ? from + s.value * 1000 : cronNext(s.value, from)
const nextAfterRun = (s: TaskSchedule | null, started: number, finished: number): number | null =>
  s?.type === 'interval' ? Math.max(started + s.value * 1000, finished) : s?.type === 'cron' ? cronNext(s.value, finished) : null

// --- events ---------------------------------------------------------------------------------------------------------------------------
export type TaskEvent = { type: 'task'; task: TaskRow } | { type: 'deleted'; id: string }
export const TASK_EVENT = 'lab-admin-task'

// --- handlers ---------------------------------------------------------------------------------------------------------------------------
export interface RunCtx {
  payload: Record<string, unknown>
  /**
   * Reports a step: it is shown while it runs and takes `ms`. With `smooth` (the default for a step of half a second or more) the progress of the task moves continuously from
   * the share of the steps done to the share with this one done, in small ticks; with `smooth` false it stays and jumps when the step ends.
   */
  step: (name: string, ms?: number, smooth?: boolean) => Promise<void>
  total: (n: number) => void
  taskId: string
}
export interface HandlerDef {
  description: string
  /** The group the task is listed under in the admin; the default is `Other`. */
  category?: string
  /** Why it cannot run here (for example `Not available in production`): it is listed, but no run starts (the counterpart of `HandlerDef::disabled` of loco_admin). */
  disabled?: string | null
  run: (c: RunCtx) => Promise<void>
}
class Cancelled extends Error {}

export function createTaskEngine(host: Pick<AdminBackendHost, 'tables' | 'nextId' | 'save' | 'sleep'>) {
  const tasks = () => host.tables().tasks
  const HANDLERS: Record<string, HandlerDef> = {
    'sessions.cleanup': {
      description: 'Remove the sessions that were not used for a month',
      category: 'Maintenance',
      async run(c) {
        c.total(2)
        await c.step('Looking for old sessions', 500)
        const cutoff = Date.now() - 30 * 86_400_000
        const t = host.tables()
        const before = t.sessions.length
        t.sessions = t.sessions.filter((s) => s.lastActive >= cutoff)
        await c.step(`Removed ${before - t.sessions.length} old sessions`, 500)
      },
    },
    'demo.progress': {
      description: 'A demo task that reports its progress step by step',
      category: 'Demo',
      async run(c) {
        const steps = ['Preparing', 'Fetching the data', 'Processing', 'Saving the result', 'Finishing']
        c.total(steps.length)
        for (const s of steps) await c.step(s, 900)
      },
    },
    'deploy.config': {
      description: 'A fake deployment of the configuration: ten steps, one every three seconds (half a minute in all)',
      category: 'Deploy',
      async run(c) {
        const steps = ['Checking the configuration', 'Building the release', 'Uploading to node 1', 'Uploading to node 2', 'Uploading to node 3', 'Restarting node 1', 'Restarting node 2', 'Restarting node 3', 'Checking the health of the nodes', 'Finishing the deployment']
        c.total(steps.length)
        for (const s of steps) await c.step(s, 3000, false) // the progress jumps every three seconds
      },
    },
    'demo.fail': {
      description: 'A demo task that always fails',
      category: 'Demo',
      async run(c) {
        c.total(3)
        await c.step('Starting', 600)
        await c.step('Calling the service', 800)
        throw new Error('demo failure: the service did not answer')
      },
    },
  }
  /** The curated actions of the service (the Run tab). */
  const ACTIONS: ActionSpec[] = [
    { name: 'deploy.config', title: 'Deploy config', category: 'Deploy', description: 'A fake deployment of the configuration to three nodes: the progress changes every three seconds and the whole run takes half a minute.', confirm: '', dangerous: false, payload: {} },
  ]

  function emit(e: TaskEvent) {
    const g = globalThis as { dispatchEvent?: (e: Event) => boolean; CustomEvent?: typeof CustomEvent }
    if (typeof g.dispatchEvent === 'function' && typeof g.CustomEvent === 'function') g.dispatchEvent(new g.CustomEvent(TASK_EVENT, { detail: e }))
    host.save()
  }
  const row = (id: string) => tasks().find((t) => t.id === id)
  function patch(id: string, set: Partial<TaskRow>) {
    const t = row(id)
    if (!t) return
    Object.assign(t, set, { updated_at: iso() })
    emit({ type: 'task', task: { ...t } })
  }

  // --- the engine -------------------------------------------------------------------------------------------------------------------------
  const running = new Map<string, { cancelled: boolean; paused: boolean }>()

  const handlers = (): HandlerInfo[] => Object.entries(HANDLERS).map(([name, h]) => ({ name, description: h.description, category: h.category ?? 'Other', disabled: h.disabled ?? null }))
  const enabled = (handler: string) => {
    const reason = HANDLERS[handler]?.disabled
    if (reason) throw new TaskError(403, `forbidden: \`${handler}\` is disabled: ${reason}`)
  }

  async function execute(id: string) {
    const t = row(id)
    if (!t) return
    const ctl = { cancelled: false, paused: false }
    running.set(id, ctl)
    const started = Date.now()
    patch(id, { status: 'in progress', progress: 0, steps: [], error: null, started_at: iso(started), completed_at: null, runs: t.runs + 1, next_run_at: null })
    let total = 1
    const ctx: RunCtx = {
      taskId: id,
      payload: (t.payload && typeof t.payload === 'object' ? t.payload : {}) as Record<string, unknown>,
      total: (n) => (total = Math.max(1, n)),
      async step(name, ms = 400, smooth = ms >= 500) {
        if (ctl.cancelled) throw new Cancelled()
        const cur = row(id)
        if (!cur) throw new Cancelled()
        const done = cur.steps.filter((s) => s.done).length
        patch(id, { steps: [...cur.steps.map((s) => ({ ...s, done: true })), { name, done: false }], progress: Math.min(0.99, done / total) })
        // the step takes `ms` of RUNNING time: a pause stops the clock; with `smooth` the progress moves a little every quarter of a second
        let active = 0
        while (active < ms) {
          const slice = Math.min(250, ms - active)
          await host.sleep(slice)
          if (ctl.cancelled) throw new Cancelled()
          if (ctl.paused) {
            while (ctl.paused && !ctl.cancelled) await host.sleep(200)
            if (ctl.cancelled) throw new Cancelled()
            continue
          }
          active += slice
          if (smooth) patch(id, { progress: Math.min(0.99, (done + Math.min(1, active / ms)) / total) })
        }
        if (ctl.cancelled) throw new Cancelled()
        const after = row(id)
        if (after) patch(id, { steps: after.steps.map((s) => ({ ...s, done: true })), progress: Math.min(1, (done + 1) / total) })
      },
    }
    try {
      await HANDLERS[t.handler]!.run(ctx)
      const finished = Date.now()
      const cur = row(id)
      if (cur) patch(id, { status: 'completed', progress: 1, completed_at: iso(finished), next_run_at: nextAfterRun(cur.schedule, started, finished) !== null ? iso(nextAfterRun(cur.schedule, started, finished)!) : null })
    } catch (e) {
      if (!(e instanceof Cancelled)) patch(id, { status: 'failed', error: e instanceof Error ? e.message : String(e), completed_at: iso(), next_run_at: (() => { const c = row(id); const n = c ? nextAfterRun(c.schedule, started, Date.now()) : null; return n === null ? null : iso(n) })() })
    } finally {
      running.delete(id)
    }
  }

  let timer: ReturnType<typeof setInterval> | undefined
  /** Starts the scheduler (once): every second the tasks whose time has come are started. */
  function ensureScheduler() {
    if (timer) return
    timer = setInterval(() => {
      const now = Date.now()
      for (const t of tasks()) {
        if (t.status === 'in progress' || t.status === 'paused' || t.status === 'cancelled' || !t.next_run_at || Date.parse(t.next_run_at) > now || running.has(t.id)) continue
        void execute(t.id)
      }
    }, 1000)
  }

  // --- the operations of the routes -------------------------------------------------------------------------------------------------------
  const need = (id: string) => row(id) ?? (() => { throw new TaskError(404, `not found: task ${id}`) })()

  function checkFields(name: string, handler: string): string {
    const n = name.trim()
    if (!n || [...n].length > 120) throw new TaskError(400, 'name must be 1–120 characters')
    if (!HANDLERS[handler]) throw new TaskError(400, `unknown handler \`${handler}\``)
    enabled(handler)
    return n
  }

  function createTask(b: { name: string; description?: string; handler: string; payload?: unknown; schedule?: TaskSchedule | null }): TaskRow {
    const name = checkFields(b.name, b.handler)
    const schedule = b.schedule ?? null
    validateSchedule(schedule)
    const now = Date.now()
    const t: TaskRow = {
      id: host.nextId('task'), name, description: (b.description ?? '').trim(), handler: b.handler, payload: b.payload == null ? {} : b.payload, steps: [], progress: 0, status: 'pending', schedule,
      next_run_at: iso(firstRun(schedule, now)), started_at: null, completed_at: null, error: null, runs: 0, updated_at: iso(now), created_at: iso(now),
    }
    tasks().push(t)
    emit({ type: 'task', task: { ...t } })
    ensureScheduler()
    return t
  }

  function updateTask(id: string, b: { name?: string; description?: string; handler?: string; payload?: unknown; schedule?: TaskSchedule | null }): TaskRow {
    const t = need(id)
    if ((t.status === 'in progress' || t.status === 'paused') && (b.handler !== undefined || b.payload !== undefined || b.schedule !== undefined)) throw new TaskError(409, 'conflict: cancel the running task before changing handler, payload or schedule')
    const set: Partial<TaskRow> = {}
    if (b.name !== undefined || b.handler !== undefined) {
      set.name = checkFields(b.name ?? t.name, b.handler ?? t.handler)
      set.handler = b.handler ?? t.handler
    }
    if (b.description !== undefined) set.description = b.description.trim()
    if (b.payload !== undefined) set.payload = b.payload == null ? {} : b.payload
    if (b.schedule !== undefined) {
      validateSchedule(b.schedule)
      set.schedule = b.schedule
      set.next_run_at = b.schedule ? iso(firstRun(b.schedule, Date.now())) : null // null = manual only
      if (t.status === 'cancelled' && b.schedule) set.status = 'pending'
    }
    patch(id, set)
    ensureScheduler()
    return row(id)!
  }

  function deleteTask(id: string) {
    const t = need(id)
    const ctl = running.get(id)
    if (ctl) ctl.cancelled = true
    void t
    host.tables().tasks = tasks().filter((x) => x.id !== id)
    emit({ type: 'deleted', id })
  }

  function runTask(id: string): TaskRow {
    const t = need(id)
    enabled(t.handler)
    if (t.status === 'in progress' || t.status === 'paused') throw new TaskError(409, 'conflict: task is already running')
    ensureScheduler()
    patch(id, { status: 'in progress', progress: 0, steps: [], error: null }) // taken at once, so a second Run is refused
    setTimeout(() => void execute(id), 0)
    return row(id)!
  }

  /** Pauses a running task: its clock stops where it is (409 when it does not run). */
  function pauseTask(id: string): TaskRow {
    const t = need(id)
    const ctl = running.get(id)
    if (t.status !== 'in progress' || !ctl) throw new TaskError(409, `conflict: task is ${t.status}, nothing to pause`)
    ctl.paused = true
    patch(id, { status: 'paused' })
    return row(id)!
  }
  /** Lets a paused task go on (409 when it is not paused). */
  function resumeTask(id: string): TaskRow {
    const t = need(id)
    const ctl = running.get(id)
    if (t.status !== 'paused' || !ctl) throw new TaskError(409, `conflict: task is ${t.status}, nothing to resume`)
    ctl.paused = false
    patch(id, { status: 'in progress' })
    return row(id)!
  }
  function cancelTask(id: string): TaskRow {
    const t = need(id)
    if (t.status === 'in progress' || t.status === 'paused') {
      const ctl = running.get(id)
      if (ctl) { ctl.cancelled = true; ctl.paused = false }
    } else if (t.status !== 'pending') throw new TaskError(409, `conflict: task is ${t.status}, nothing to cancel`)
    patch(id, { status: 'cancelled', completed_at: iso(), next_run_at: null })
    return row(id)!
  }

  /** The curated actions with the state of their task row (`GET /tasks/actions`). */
  function actions() {
    return ACTIONS.map((a) => {
      const t = tasks().find((x) => x.handler === a.name && x.name === a.title)
      return { ...a, category: a.category ?? HANDLERS[a.name]?.category ?? 'Other', disabled: HANDLERS[a.name]?.disabled ?? null, task_id: t?.id ?? null, status: t?.status ?? null, runs: t?.runs ?? 0, started_at: t?.started_at ?? null, completed_at: t?.completed_at ?? null, error: t?.error ?? null }
    })
  }

  /** The one task row of an action, made when it is first needed (a run or its edit page), without a schedule: 404 for an unknown action. */
  function actionRow(name: string): TaskRow {
    const a = ACTIONS.find((x) => x.name === name)
    if (!a) throw new TaskError(404, `not found: action ${name}`)
    let t = tasks().find((x) => x.handler === a.name && x.name === a.title)
    if (!t) {
      t = createTask({ name: a.title, description: a.description, handler: a.name, payload: a.payload, schedule: null })
      // the row of an action is run by hand only
      patch(t.id, { next_run_at: null })
    }
    return t
  }

  /** Runs an action on its one task row (made at the first run, without a schedule): 404 for an unknown action, 409 while it runs. */
  function runAction(name: string): TaskRow {
    enabled(name)
    const t = actionRow(name)
    if (t.status === 'in progress' || t.status === 'paused') throw new TaskError(409, `conflict: action \`${name}\` is running`)
    return runTask(t.id)
  }

  return {
    registerHandler(name: string, def: HandlerDef) {
      HANDLERS[name] = def
    },
    /** A curated action runs the handler of the same `name`. */
    registerAction(spec: ActionSpec) {
      ACTIONS.push(spec)
    },
    handlers, ensureScheduler, createTask, updateTask, deleteTask, runTask, pauseTask, resumeTask, cancelTask, actions, runAction, openAction: actionRow,
  }
}
export type TaskEngine = ReturnType<typeof createTaskEngine>
