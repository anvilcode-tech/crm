// Tasks (legacy: crm/productivity): priority and status, the timer of a task and its private reminders.
import { Hono } from 'hono'
import { ReminderInput, TASK_PRIORITIES, TASK_STATUSES, TaskCreate, TaskPatch, TaskReplace, type Task, type TimeEntry } from '../../shared/schemas'
import type { Env } from '../app'
import { body, fail, isYmd, notFound, nowSeconds, trim, type C } from './util'

export const tasks = new Hono<Env>()

function titleAndPriority(c: C, title: string, priority: string): { title: string; priority: Task['priority'] } | Response {
  const t = trim(title)
  if (!t) return fail(c, 400, 'Title is required')
  const p = trim(priority).toLowerCase()
  if (!(TASK_PRIORITIES as readonly string[]).includes(p)) return fail(c, 400, `Priority must be one of: ${TASK_PRIORITIES.join(', ')}`)
  return { title: t, priority: p as Task['priority'] }
}
function statusOf(c: C, status: string): Task['status'] | Response {
  const s = trim(status).toLowerCase()
  if (!(TASK_STATUSES as readonly string[]).includes(s)) return fail(c, 400, `Status must be one of: ${TASK_STATUSES.join(', ')}`)
  return s as Task['status']
}
/** The due date: a real YYYY-MM-DD, or none (an empty text is none). */
function dueOf(c: C, due: string | null | undefined): { due: string | null } | Response {
  const d = trim(due)
  if (!d) return { due: null }
  return isYmd(d) ? { due: d } : fail(c, 400, 'Due date must be YYYY-MM-DD')
}

tasks.get('/', async (c) => c.json(await c.var.repo.all('tasks')))

tasks.post('/', body(TaskCreate), async (c) => {
  const input = c.req.valid('json')
  const tp = titleAndPriority(c, input.title, input.priority)
  if (tp instanceof Response) return tp
  const due = dueOf(c, input.due_date)
  if (due instanceof Response) return due
  return c.json(
    await c.var.repo.insert('tasks', 't', {
      title: tp.title,
      description: input.description == null ? null : trim(input.description),
      due_date: due.due,
      priority: tp.priority,
      assignee: input.assignee == null ? null : trim(input.assignee),
      status: 'todo',
    }),
    201,
  )
})

tasks.get('/:id', async (c) => {
  const row = await c.var.repo.get('tasks', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Task')
})

tasks.put('/:id', body(TaskReplace), async (c) => {
  const input = c.req.valid('json')
  const tp = titleAndPriority(c, input.title, input.priority)
  if (tp instanceof Response) return tp
  const status = statusOf(c, input.status)
  if (status instanceof Response) return status
  const due = dueOf(c, input.due_date)
  if (due instanceof Response) return due
  const row = await c.var.repo.update('tasks', c.req.param('id'), {
    title: tp.title,
    description: input.description == null ? null : trim(input.description),
    due_date: due.due,
    priority: tp.priority,
    assignee: input.assignee == null ? null : trim(input.assignee),
    status,
  })
  return row ? c.json(row) : notFound(c, 'Task')
})

tasks.patch('/:id', body(TaskPatch), async (c) => {
  const status = statusOf(c, c.req.valid('json').status)
  if (status instanceof Response) return status
  const row = await c.var.repo.update('tasks', c.req.param('id'), { status })
  return row ? c.json(row) : notFound(c, 'Task')
})

/** Deletes the task with its timer entries and reminders. */
tasks.delete('/:id', async (c) => {
  const id = c.req.param('id')
  if (!(await c.var.repo.remove('tasks', id))) return notFound(c, 'Task')
  await c.var.repo.removeWhere('time_entries', 'task_id', id)
  await c.var.repo.removeWhere('reminders', 'task_id', id)
  return c.body(null, 204)
})

// --- the timer: a running entry counts up to now -------------------------------------------------------------------------------------------
const withDuration = (e: TimeEntry, now = nowSeconds()): TimeEntry => ({ ...e, duration_seconds: Math.max(0, (e.stopped_at ?? now) - e.started_at) })

tasks.get('/:id/time-tracking', async (c) => {
  const rows = await c.var.repo.where('time_entries', 'task_id', c.req.param('id'))
  return c.json(rows.sort((a, b) => a.started_at - b.started_at || (a.id < b.id ? -1 : 1)).map((e) => withDuration(e)))
})

/** Starts a timer; one that is already running is returned as it is. */
tasks.post('/:id/time-tracking/start', async (c) => {
  const id = c.req.param('id')
  const running = (await c.var.repo.where('time_entries', 'task_id', id)).find((e) => e.stopped_at === null)
  if (running) return c.json(withDuration(running))
  const row = await c.var.repo.insert('time_entries', 'te', { task_id: id, started_at: nowSeconds(), stopped_at: null, duration_seconds: 0 })
  return c.json(withDuration(row))
})

tasks.post('/:id/time-tracking/stop', async (c) => {
  const running = (await c.var.repo.where('time_entries', 'task_id', c.req.param('id'))).find((e) => e.stopped_at === null)
  if (!running) return c.json({ error: 'No running timer for this task' }, 404)
  const stopped = Math.max(nowSeconds(), running.started_at)
  const row = await c.var.repo.update('time_entries', running.id, { stopped_at: stopped })
  return c.json(withDuration(row!, stopped))
})

// --- reminders: private notes of a task, listed while they are active -------------------------------------------------------------------
tasks.get('/:id/reminders', async (c) => {
  const rows = await c.var.repo.where('reminders', 'task_id', c.req.param('id'))
  return c.json(rows.filter((r) => r.dismissed_at === null).sort((a, b) => a.created_at - b.created_at))
})

tasks.post('/:id/reminders', body(ReminderInput), async (c) => {
  const message = trim(c.req.valid('json').message)
  if (!message) return fail(c, 400, 'Reminder message is required')
  return c.json(await c.var.repo.insert('reminders', 'rem', { task_id: c.req.param('id'), message, created_at: nowSeconds(), dismissed_at: null }), 201)
})

tasks.post('/:id/reminders/:rid/dismiss', async (c) => {
  const row = await c.var.repo.get('reminders', c.req.param('rid'))
  if (!row || row.task_id !== c.req.param('id')) return notFound(c, 'Reminder')
  if (row.dismissed_at !== null) return c.json(row)
  return c.json(await c.var.repo.update('reminders', row.id, { dismissed_at: nowSeconds() }))
})
