/**
 * @anvilcrm/tasks: the UI half of the tasks package. Its own sidebar section "Tasks": My tasks (`/app/tasks`) and All tasks (`/app/tasks/all`), each a list or a
 * board of three columns (to do, in progress, done) with a quick-add form; a page per task (`/app/tasks/$id`) to edit it. A dashboard widget lists my open
 * tasks. Another module links here with `?link_kind=agency.project&link_id=<id>`: the page then shows the tasks of that record and new tasks get the link.
 * A task may be about any record of the registry (`RecordLink`, `RecordPicker` of the web SDK). It imports nothing but `@anvilcrm/web-sdk`.
 */
import {
  api,
  Button,
  Card,
  defineModule,
  Empty,
  ErrorText,
  Field,
  formatDate,
  Input,
  Link,
  RecordLink,
  type RecordProps,
  type RecordRefValue,
  RecordPicker,
  Page,
  Select,
  Stat,
  StatGrid,
  Table,
  tr,
  useCan,
  useMutation,
  useNavigate,
  useParams,
  useRecord,
  useQuery,
  useQueryClient,
  useShell,
} from '@anvilcrm/web-sdk'
import { type FormEvent, useState } from 'react'

import { ru } from './ru.ts'

// --- the data -----------------------------------------------------------------------------------------------------------------------------------------------

const STATUSES = ['todo', 'doing', 'done'] as const
type Status = (typeof STATUSES)[number]
const STATUS_LABEL: Record<Status, string> = { todo: 'To do', doing: 'In progress', done: 'Done' }
const PRIORITIES = ['high', 'normal', 'low'] as const
type Priority = (typeof PRIORITIES)[number]
const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', normal: 'Normal', low: 'Low' }

interface Task {
  id: string
  title: string
  description: string
  status: Status
  priority: Priority
  assignee_id: string | null
  assignee: string | null
  due_on: string | null
  overdue: boolean
  link_kind: string
  link_id: string | null
  source: 'manual' | 'event'
  created_by: string | null
  author: string | null
  created_at: string
  done_at: string | null
}

interface Summary {
  mine_open: number
  mine_overdue: number
  mine_today: number
  open: number
  overdue: number
  done_week: number
}

interface Member {
  user_id: string
  name: string
  email: string
  role: string
}

/** A loose link to a record of another module, from the address of the page. */
interface LinkRef {
  link_kind: string
  link_id: string
}

function useWs() {
  return useShell().workspace.id
}

function useMembers() {
  const ws = useWs()
  return useQuery({ queryKey: ['tasks', 'members', ws], queryFn: () => api<Member[]>('/workspace/members') })
}

function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['tasks'] })
}

function linkFromUrl(): LinkRef | null {
  const q = new URLSearchParams(window.location.search)
  const kind = q.get('link_kind')
  const id = q.get('link_id')
  return kind && id ? { link_kind: kind, link_id: id } : null
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

// --- small parts --------------------------------------------------------------------------------------------------------------------------------------------

/** The record of another module a task is about: the registry of the web SDK shows its current name and opens it. */
function TaskRecord({ task }: { task: Pick<Task, 'link_kind' | 'link_id'> }) {
  if (!task.link_kind || !task.link_id) return null
  return (
    <span data-testid="task-record">
      <RecordLink kind={task.link_kind} id={task.link_id} className="tk-record" />
    </span>
  )
}

function DueBadge({ task }: { task: Task }) {
  if (!task.due_on) return <span className="ac-muted">—</span>
  if (task.overdue)
    return (
      <span className="ui-badge ui-badge-destructive" data-testid="task-overdue">
        {formatDate(task.due_on)}
      </span>
    )
  if (task.status !== 'done' && task.due_on === today()) return <span className="ui-badge ui-badge-secondary">{tr('Today')}</span>
  return <span>{formatDate(task.due_on)}</span>
}

function PriorityMark({ priority }: { priority: Priority }) {
  return (
    <span className={`tk-priority tk-priority-${priority}`} data-priority={priority}>
      {tr(PRIORITY_LABEL[priority])}
    </span>
  )
}

/** The round box in front of a task: closes it, or opens a done task again. */
function DoneBox({ task }: { task: Task }) {
  const refresh = useRefresh()
  const can = useCan('tasks.write')
  const done = task.status === 'done'
  const toggle = useMutation({ mutationFn: () => api(`/tasks/${task.id}`, { method: 'PUT', body: { status: done ? 'todo' : 'done' } }), onSuccess: refresh })
  return (
    <input
      type="checkbox"
      className="tk-check"
      checked={done}
      disabled={!can || toggle.isPending}
      onChange={() => toggle.mutate()}
      aria-label={done ? tr('Open again') : tr('Mark done')}
      data-testid="task-done"
    />
  )
}

function TaskTitle({ task, hideRecord }: { task: Task; hideRecord?: boolean }) {
  return (
    <div className="tk-title">
      <Link to="/app/tasks/$id" params={{ id: task.id }} className={task.status === 'done' ? 'tk-link tk-link-done' : 'tk-link'} data-testid="task-link">
        {task.title}
      </Link>
      {!hideRecord && <TaskRecord task={task} />}
    </div>
  )
}

// --- the quick-add form -------------------------------------------------------------------------------------------------------------------------------------

function QuickAdd({ link, defaultAssignee }: { link: LinkRef | null; defaultAssignee: string }) {
  const refresh = useRefresh()
  const members = useMembers()
  const [f, setF] = useState({ title: '', assignee_id: defaultAssignee, due_on: '', priority: 'normal' })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const add = useMutation({
    mutationFn: () => api('/tasks', { body: { ...f, assignee_id: f.assignee_id || null, due_on: f.due_on || null, ...(link ?? {}) } }),
    onSuccess: () => (refresh(), setF({ ...f, title: '', due_on: '' })),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (f.title.trim()) add.mutate()
  }
  return (
    <Card>
      <form className="tk-add" onSubmit={submit} data-testid="task-form">
        <Input value={f.title} onChange={set('title')} placeholder={tr('What needs to be done?')} maxLength={300} required data-testid="task-title" />
        <Select value={f.assignee_id} onChange={set('assignee_id')} aria-label={tr('Assignee')} data-testid="task-assignee">
          <option value="">{tr('Nobody')}</option>
          {(members.data ?? []).map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.name}
            </option>
          ))}
        </Select>
        <Input type="date" value={f.due_on} onChange={set('due_on')} aria-label={tr('Due')} data-testid="task-due" />
        <Select value={f.priority} onChange={set('priority')} aria-label={tr('Priority')} data-testid="task-priority">
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {tr(PRIORITY_LABEL[p])}
            </option>
          ))}
        </Select>
        <Button type="submit" disabled={add.isPending} data-testid="task-add">
          {tr('Add task')}
        </Button>
      </form>
      <ErrorText error={add.error} />
    </Card>
  )
}

// --- the list and the board ---------------------------------------------------------------------------------------------------------------------------------

function TaskTable({ rows, showAssignee, hideRecord }: { rows: Task[]; showAssignee: boolean; hideRecord?: boolean }) {
  if (rows.length === 0) return <Empty>{tr('No tasks here.')}</Empty>
  return (
    <div className="ac-scroll" data-testid="task-list">
      <Table
        rows={rows}
        rowKey={(t) => t.id}
        columns={[
          { header: '', cell: (t) => <DoneBox task={t} /> },
          { header: tr('Task'), cell: (t) => <TaskTitle task={t} hideRecord={hideRecord} /> },
          ...(showAssignee ? [{ header: tr('Assignee'), cell: (t: Task) => t.assignee ?? <span className="ac-muted">{tr('Nobody')}</span> }] : []),
          { header: tr('Due'), cell: (t) => <DueBadge task={t} /> },
          { header: tr('Priority'), cell: (t) => <PriorityMark priority={t.priority} /> },
          { header: tr('Status'), cell: (t) => <StatusSelect task={t} /> },
        ]}
      />
    </div>
  )
}

function StatusSelect({ task }: { task: Task }) {
  const refresh = useRefresh()
  const can = useCan('tasks.write')
  const save = useMutation({ mutationFn: (status: string) => api(`/tasks/${task.id}`, { method: 'PUT', body: { status } }), onSuccess: refresh })
  return (
    <Select className="tk-status" value={task.status} disabled={!can} onChange={(e) => save.mutate(e.target.value)} aria-label={tr('Status')} data-testid="task-status">
      {STATUSES.map((s) => (
        <option key={s} value={s}>
          {tr(STATUS_LABEL[s])}
        </option>
      ))}
    </Select>
  )
}

function Board({ rows, showAssignee }: { rows: Task[]; showAssignee: boolean }) {
  const refresh = useRefresh()
  const can = useCan('tasks.write')
  const move = useMutation({ mutationFn: ({ id, status }: { id: string; status: Status }) => api(`/tasks/${id}`, { method: 'PUT', body: { status } }), onSuccess: refresh })
  return (
    <div className="tk-board" data-testid="task-board">
      {STATUSES.map((s, i) => {
        const cards = rows.filter((t) => t.status === s)
        return (
          <section key={s} className="tk-column" data-status={s} data-testid="task-column">
            <header>
              <b>{tr(STATUS_LABEL[s])}</b>
              <span className="ac-muted">{cards.length}</span>
            </header>
            <ul>
              {cards.map((t) => (
                <li key={t.id} className="ui-card tk-card" data-testid="task-card" data-overdue={t.overdue || undefined}>
                  <TaskTitle task={t} />
                  <div className="tk-card-meta">
                    {showAssignee && <span>{t.assignee ?? tr('Nobody')}</span>}
                    <DueBadge task={t} />
                    <PriorityMark priority={t.priority} />
                  </div>
                  {can && (
                    <div className="tk-card-moves">
                      {i > 0 && (
                        <Button variant="ghost" onClick={() => move.mutate({ id: t.id, status: STATUSES[i - 1] })} data-testid="task-back">
                          ← {tr(STATUS_LABEL[STATUSES[i - 1]])}
                        </Button>
                      )}
                      {i < STATUSES.length - 1 && (
                        <Button variant="ghost" onClick={() => move.mutate({ id: t.id, status: STATUSES[i + 1] })} data-testid="task-next">
                          {tr(STATUS_LABEL[STATUSES[i + 1]])} →
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

// --- the pages ----------------------------------------------------------------------------------------------------------------------------------------------

function TasksView({ mine }: { mine: boolean }) {
  const ws = useWs()
  const { user } = useShell()
  const canWrite = useCan('tasks.write')
  const members = useMembers()
  const [link, setLink] = useState<LinkRef | null>(linkFromUrl)
  const [view, setView] = useState<'list' | 'board'>('list')
  const [status, setStatus] = useState(link ? '' : 'open')
  const [assignee, setAssignee] = useState('')
  const [overdue, setOverdue] = useState(false)
  const [q, setQ] = useState('')
  const query = {
    assignee: mine ? 'me' : assignee || undefined,
    status: view === 'board' ? undefined : status || undefined,
    link_kind: link?.link_kind,
    link_id: link?.link_id,
    overdue: overdue || undefined,
    q: q || undefined,
  }
  const tasks = useQuery({ queryKey: ['tasks', 'list', ws, query], queryFn: () => api<Task[]>('/tasks', { query }) })
  const summary = useQuery({ queryKey: ['tasks', 'summary', ws], queryFn: () => api<Summary>('/tasks/summary') })
  const s = summary.data
  const rows = tasks.data ?? []
  const linked = useRecord(link ? { kind: link.link_kind, id: link.link_id } : null)
  const title = link ? tr('Tasks: {name}', { name: linked.data?.title ?? '…' }) : mine ? tr('My tasks') : tr('All tasks')
  return (
    <Page
      title={title}
      description={mine ? tr('What is on you, the overdue first.') : tr('Every task of the workspace, the overdue first.')}
      actions={
        <div className="tk-views">
          <Button variant={view === 'list' ? 'primary' : 'outline'} onClick={() => setView('list')} data-testid="view-list">
            {tr('List')}
          </Button>
          <Button variant={view === 'board' ? 'primary' : 'outline'} onClick={() => setView('board')} data-testid="view-board">
            {tr('Board')}
          </Button>
        </div>
      }
    >
      {!link && s && (
        <StatGrid>
          {mine ? (
            <>
              <Stat label={tr('Open')} value={s.mine_open} />
              <Stat label={tr('Overdue')} value={<span className={s.mine_overdue ? 'tk-bad' : undefined}>{s.mine_overdue}</span>} />
              <Stat label={tr('Due today')} value={s.mine_today} />
              <Stat label={tr('Done in 7 days')} value={s.done_week} hint={tr('the whole workspace')} />
            </>
          ) : (
            <>
              <Stat label={tr('Open')} value={s.open} />
              <Stat label={tr('Overdue')} value={<span className={s.overdue ? 'tk-bad' : undefined}>{s.overdue}</span>} />
              <Stat label={tr('Mine')} value={s.mine_open} />
              <Stat label={tr('Done in 7 days')} value={s.done_week} />
            </>
          )}
        </StatGrid>
      )}
      {link && (
        <div className="tk-linkbar" data-testid="task-linkbar">
          <span>{tr('Tasks of')}</span> <TaskRecord task={link} />
          <Button variant="ghost" onClick={() => (setLink(null), setStatus('open'), window.history.replaceState(null, '', window.location.pathname))} data-testid="task-unlink">
            {tr('Show every task')}
          </Button>
        </div>
      )}
      {canWrite && <QuickAdd link={link} defaultAssignee={mine ? user.id : ''} />}
      <div className="tk-filters" data-testid="task-filters">
        {view === 'list' && (
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={tr('Status')} data-testid="filter-status">
            <option value="open">{tr('Open')}</option>
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {tr(STATUS_LABEL[st])}
              </option>
            ))}
            <option value="">{tr('Any status')}</option>
          </Select>
        )}
        {!mine && (
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label={tr('Assignee')} data-testid="filter-assignee">
            <option value="">{tr('Everybody')}</option>
            <option value="none">{tr('Nobody')}</option>
            {(members.data ?? []).map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.name}
              </option>
            ))}
          </Select>
        )}
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Search')} data-testid="filter-q" />
        <label className="tk-check-label">
          <input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} data-testid="filter-overdue" /> {tr('Overdue only')}
        </label>
      </div>
      <ErrorText error={tasks.error} />
      {tasks.isSuccess && (view === 'list' ? <TaskTable rows={rows} showAssignee={!mine} /> : <Board rows={rows} showAssignee={!mine} />)}
    </Page>
  )
}

function MyTasksPage() {
  return <TasksView mine />
}

function AllTasksPage() {
  return <TasksView mine={false} />
}

function TaskPage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const ws = useWs()
  const task = useQuery({ queryKey: ['tasks', 'one', ws, id], queryFn: () => api<Task>(`/tasks/${id}`) })
  return (
    <Page title={task.data?.title ?? tr('Task')} actions={<Link to="/app/tasks">{tr('My tasks')}</Link>}>
      <ErrorText error={task.error} />
      {task.data && <TaskForm key={task.data.id} task={task.data} />}
    </Page>
  )
}

function TaskForm({ task }: { task: Task }) {
  const refresh = useRefresh()
  const navigate = useNavigate()
  const members = useMembers()
  const { user } = useShell()
  const canWrite = useCan('tasks.write')
  const canDelete = useCan('tasks.delete') || task.created_by === user.id
  const [f, setF] = useState({
    title: task.title,
    description: task.description,
    status: task.status as string,
    priority: task.priority as string,
    assignee_id: task.assignee_id ?? '',
    due_on: task.due_on ?? '',
  })
  const [about, setAbout] = useState<RecordRefValue | null>(task.link_kind && task.link_id ? { kind: task.link_kind, id: task.link_id } : null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => api(`/tasks/${task.id}`, { method: 'PUT', body: { ...f, assignee_id: f.assignee_id || null, due_on: f.due_on || null, link_kind: about?.kind ?? '', link_id: about?.id ?? null } }),
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: () => api(`/tasks/${task.id}`, { method: 'DELETE' }),
    onSuccess: () => (refresh(), navigate({ to: '/app/tasks' })),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <div className="ac-grid">
      <Card title={tr('Task')}>
        <form className="ac-form" onSubmit={submit} data-testid="task-edit">
          <Field label={tr('Title')}>
            <Input value={f.title} onChange={set('title')} required maxLength={300} disabled={!canWrite} data-testid="edit-title" />
          </Field>
          <Field label={tr('Description')}>
            <textarea className="ui-textarea-control tk-textarea" value={f.description} onChange={set('description')} maxLength={5000} rows={6} disabled={!canWrite} data-testid="edit-description" />
          </Field>
          <div className="ac-form ac-form-row">
            <Field label={tr('Status')}>
              <Select value={f.status} onChange={set('status')} disabled={!canWrite} data-testid="edit-status">
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {tr(STATUS_LABEL[s])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tr('Priority')}>
              <Select value={f.priority} onChange={set('priority')} disabled={!canWrite} data-testid="edit-priority">
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {tr(PRIORITY_LABEL[p])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tr('Assignee')}>
              <Select value={f.assignee_id} onChange={set('assignee_id')} disabled={!canWrite} data-testid="edit-assignee">
                <option value="">{tr('Nobody')}</option>
                {(members.data ?? []).map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tr('Due')}>
              <Input type="date" value={f.due_on} onChange={set('due_on')} disabled={!canWrite} data-testid="edit-due" />
            </Field>
          </div>
          {canWrite && (
            <div className="ui-field">
              <span className="ui-label">{tr('About')}</span>
              <RecordPicker value={about} onChange={setAbout} exclude={['tasks.task']} placeholder={tr('A project, a company, a person...')} testid="edit-about" />
            </div>
          )}
          <ErrorText error={save.error ?? remove.error} />
          <div className="tk-actions">
            {canWrite && (
              <Button type="submit" disabled={save.isPending} data-testid="edit-save">
                {save.isSuccess ? tr('Saved') : tr('Save')}
              </Button>
            )}
            {canDelete && (
              <Button type="button" variant="danger" onClick={() => window.confirm(tr('Delete this task?')) && remove.mutate()} data-testid="edit-delete">
                {tr('Delete')}
              </Button>
            )}
          </div>
        </form>
      </Card>
      <Card title={tr('Details')}>
        <dl className="tk-details">
          {task.link_kind && (
            <>
              <dt>{tr('About')}</dt>
              <dd>
                <TaskRecord task={task} />
              </dd>
            </>
          )}
          <dt>{tr('Added by')}</dt>
          <dd>{task.source === 'event' ? tr('{name}, automatically', { name: task.author ?? '—' }) : (task.author ?? '—')}</dd>
          <dt>{tr('Added')}</dt>
          <dd>{formatDate(task.created_at)}</dd>
          {task.done_at && (
            <>
              <dt>{tr('Done')}</dt>
              <dd>{formatDate(task.done_at)}</dd>
            </>
          )}
        </dl>
      </Card>
    </div>
  )
}

// --- the dashboard widget ----------------------------------------------------------------------------------------------------------------------------------

function MyTasksWidget() {
  const ws = useWs()
  const query = { assignee: 'me', status: 'open' }
  const tasks = useQuery({ queryKey: ['tasks', 'list', ws, query], queryFn: () => api<Task[]>('/tasks', { query }) })
  const rows = (tasks.data ?? []).slice(0, 6)
  return (
    <Card title={tr('My tasks')} actions={<Link to="/app/tasks">{tr('All of them')}</Link>}>
      <ErrorText error={tasks.error} />
      {tasks.isSuccess && rows.length === 0 ? (
        <p className="ac-muted">{tr('Nothing on you. Nice.')}</p>
      ) : (
        <ul className="ac-list tk-widget" data-testid="my-tasks-widget">
          {rows.map((t) => (
            <li key={t.id}>
              <DoneBox task={t} />
              <TaskTitle task={t} />
              <DueBadge task={t} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// --- the Tasks tab of a record of another module ---------------------------------------------------------------------------------------------------------

/** The tasks about one record, open first, with a quick-add form that links new tasks to it. */
function RecordTasks({ kind, id }: RecordProps) {
  const ws = useWs()
  const { user } = useShell()
  const canWrite = useCan('tasks.write')
  const [done, setDone] = useState(false)
  const query = { link_kind: kind, link_id: id, status: done ? undefined : 'open' }
  const tasks = useQuery({ queryKey: ['tasks', 'list', ws, query], queryFn: () => api<Task[]>('/tasks', { query }) })
  return (
    <div className="ac-form" data-testid="record-tasks">
      {canWrite && <QuickAdd link={{ link_kind: kind, link_id: id }} defaultAssignee={user.id} />}
      <label className="tk-check-label">
        <input type="checkbox" className="tk-check" checked={done} onChange={(e) => setDone(e.target.checked)} data-testid="record-tasks-done" /> {tr('Show done tasks')}
      </label>
      <ErrorText error={tasks.error} />
      {tasks.data && <TaskTable rows={tasks.data} showAssignee hideRecord />}
    </div>
  )
}

export default defineModule({
  id: 'tasks',
  label: 'Tasks',
  nav: [
    { to: '/app/tasks', label: 'My tasks', icon: 'tasks', permission: 'tasks.read' },
    { to: '/app/tasks/all', label: 'All tasks', icon: 'calendar', permission: 'tasks.read' },
  ],
  routes: [
    { path: 'tasks', component: MyTasksPage },
    { path: 'tasks/all', component: AllTasksPage },
    { path: 'tasks/$id', component: TaskPage },
  ],
  widgets: [{ id: 'my-tasks', component: MyTasksWidget, permission: 'tasks.read' }],
  // a Tasks tab on the page of every record of another module (a company, a project, a person, an invoice)
  extends: [{ place: 'record.tabs', id: 'tasks', kinds: '*', label: 'Tasks', component: RecordTasks, permission: 'tasks.read' }],
  translations: { ru },
})
