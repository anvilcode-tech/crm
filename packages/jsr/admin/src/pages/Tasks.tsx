// /app/admin/tasks (packages/admin_ui/src/pages/tasks.rs): two tabs, Tasks (the curated actions of the service as cards, then the list of every system task with its buttons) and Logs (the same tasks read only, with their
// status, progress and schedule), a New / Edit dialog, and a "Live" dot: the list is updated by the events of the in-page backend (the websocket of the real admin).
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Fragment, useEffect, useState } from 'react'
import { tr } from '../host.ts'
import { overridable } from '../extend.tsx'
import { adminApi, fmtDt, humanError, matches, TASK_EVENT, useAdminList, type Action, type HandlerInfo, type Schedule, type Task, type TaskEvent, usePermissions } from '../api.ts'
import { AdminPage } from '../layout.tsx'
import { Field, Form, Input, SearchInput, SelectControl, Textarea } from '../ui/forms.tsx'
import { useConfirm } from '../ui/overlays.tsx'
import { AdminIcon, Badge, Button, Card, PageHeader, Progress } from '../ui/primitives.tsx'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx'
import { Tabs, TabsContent } from '../ui/navigation.tsx'
import { useToast } from '../ui/toast.tsx'
import { ErrorBanner, FormActions, TableCard, useAct, FormPage, ItemPage, useBackTo, useGo } from './shared.tsx'

export const statusLabel = (s: string) => ({ pending: tr('Pending'), 'in progress': tr('Running'), paused: tr('Paused'), completed: tr('Completed'), cancelled: tr('Cancelled'), failed: tr('Failed') })[s as 'pending'] ?? '—'
export const statusVariant = (s: string) => (s === 'in progress' ? 'info' : s === 'paused' ? 'warning' : s === 'completed' ? 'success' : s === 'failed' ? 'destructive' : 'outline') as 'info' | 'warning' | 'success' | 'destructive' | 'outline'

const secsText = (n: number) => (n % 86400 === 0 ? tr('{n} d', { n: n / 86400 }) : n % 3600 === 0 ? tr('{n} h', { n: n / 3600 }) : n % 60 === 0 ? tr('{n} min', { n: n / 60 }) : tr('{n} s', { n }))
export function scheduleText(s: Schedule | null): string {
  if (!s) return tr('manual')
  if (s.type === 'interval') return tr('every {n}', { n: secsText(s.value) })
  if (s.type === 'cron') return tr('cron: {expr}', { expr: s.value })
  return tr('once, after {n}', { n: secsText(s.value) })
}
const lastStep = (t: Task) => t.steps[t.steps.length - 1]?.name ?? ''

/** The task list kept live: the REST list once, then the events of the backend (a task changed, a task deleted). */
function useLiveTasks() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    const on = (ev: Event) => {
      const d = (ev as CustomEvent<TaskEvent>).detail
      setTasks((list) => (d.type === 'task' ? (list.some((t) => t.id === d.task.id) ? list.map((t) => (t.id === d.task.id ? d.task : t)) : [d.task, ...list]) : list.filter((t) => t.id !== d.id)))
    }
    window.addEventListener(TASK_EVENT, on)
    const load = () => adminApi<{ items: Task[] }>('GET', '/tasks', 'screen.adminTasks').then((r) => alive && (setTasks(r.items), setLoaded(true), setError('')), (e) => alive && setError(humanError(e)))
    void load()
    // the loco backend has no event channel yet: its tasks are read again every two seconds (the in-page backend of the prototype sends the events above as well)
    const timer = window.setInterval(() => void load(), 2000)
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener(TASK_EVENT, on) }
  }, [])
  return { tasks, loaded, online: loaded, error }
}

function OnlineDot({ online }: { online: boolean }) {
  return <span className="adm-live" data-on={online} data-testid="adm-live"><span className="adm-live-dot" />{online ? tr('Live') : tr('Connecting…')}</span>
}

function AdminTasksCore() {
  return <AdminPage title={tr('Tasks')} permission="system.tasks.list"><TasksContent /></AdminPage>
}

function TasksContent() {
  const navigate = useNavigate()
  const perms = usePermissions()
  const tabParam = (useSearch({ strict: false }) as { tab?: string }).tab
  const live = useLiveTasks()
  const actions = useAdminList<Action>('task-actions', '/tasks/actions', 'screen.adminTasks')
  const handlers = useAdminList<HandlerInfo>('task-handlers', '/tasks/handlers', 'screen.adminTasks')
  // the tab of the URL, else "Tasks" (the task cards in their categories); "Logs" is the read-only table of the same tasks
  const [active, setActive] = useState(tabParam === 'all' ? 'all' : 'run')
  const choose = (tab: string) => {
    setActive(tab)
    void navigate({ to: '/app/admin/tasks' as never, search: { tab } as never, replace: true })
  }
  const go = useGo()
  const [query, setQuery] = useState('')
  const categoryOf = (t: Task) => handlers.items.find((h) => h.name === t.handler)?.category ?? 'Other'
  const visible = live.tasks.filter((t) => matches(query, [t.name, t.handler, t.description, statusLabel(t.status), categoryOf(t)]))
  // the Logs table lists the tasks in groups by category (the category of their handler), the groups by name with `Other` last, the tasks of a group by name
  const groups = [...new Set(visible.map(categoryOf))].sort((a, b) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b))).map((category) => ({ category, tasks: visible.filter((t) => categoryOf(t) === category).sort((a, b) => a.name.localeCompare(b.name)) }))

  /** The table of every system task, read only: what happened to them, with their schedule (the Logs tab). */
  const logTable = () => (
    <TableCard compact title={tr('System task running')} empty={!visible.length && live.loaded} emptyText={tr('No tasks.')} query={query} onQuery={setQuery} placeholder={tr('Search tasks…')} data-testid="adm-table">
      <TableHeader>
        <TableRow><TableHead>{tr('Task')}</TableHead><TableHead>{tr('Status')}</TableHead><TableHead>{tr('Progress')}</TableHead><TableHead>{tr('Schedule')}</TableHead><TableHead>{tr('Next run')}</TableHead><TableHead>{tr('Runs')}</TableHead></TableRow>
      </TableHeader>
      <TableBody>
        {groups.map((g) => (
          <Fragment key={g.category}>
            <TableRow className="adm-group-row" data-testid="adm-group" data-category={g.category}>
              <TableCell colSpan={6}><strong>{tr(g.category)}</strong> <span className="adm-muted">{g.tasks.length}</span></TableCell>
            </TableRow>
            {g.tasks.map((t) => {
              const live1 = t.status === 'in progress' || t.status === 'paused'
              return (
                <TableRow key={t.id} data-testid="adm-row" data-name={t.name} data-status={t.status} data-category={g.category}>
                  <TableCell>
                    <div><strong>{t.name}</strong></div>
                    <div className="adm-muted adm-clip adm-task-desc" title={t.description}>{t.handler}{t.description && ` · ${t.description}`}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(t.status)} data-testid="adm-status">{statusLabel(t.status)}</Badge>
                    {t.error && <div className="adm-muted adm-clip" title={t.error} data-testid="adm-task-error">{t.error}</div>}
                  </TableCell>
                  <TableCell className="adm-progress-cell">
                    <Progress value={t.progress * 100} label={tr('Progress')} size="sm" showValue />
                    {live1 && lastStep(t) && <div className="adm-muted adm-step" title={lastStep(t)} data-testid="adm-step">{lastStep(t)}</div>}
                  </TableCell>
                  <TableCell>{scheduleText(t.schedule)}</TableCell>
                  <TableCell>{t.next_run_at ? fmtDt(t.next_run_at) : '—'}</TableCell>
                  <TableCell data-testid="adm-runs">{t.runs}</TableCell>
                </TableRow>
              )
            })}
          </Fragment>
        ))}
      </TableBody>
    </TableCard>
  )

  return (
    <div data-spec="screen.adminTasks">
      <PageHeader title={tr('Tasks')} description={tr('Background and scheduled jobs of the service, updated live.')}>
        <OnlineDot online={live.online} />
        {active === 'run' && perms.can('system.tasks.create') && <Button iconLeft="plus" data-testid="adm-create" onClick={() => go('/app/admin/tasks/new')}>{tr('Create task')}</Button>}
      </PageHeader>
      <ErrorBanner error={live.error} />
      <Tabs active={active} onChange={choose} tabs={[['run', tr('Tasks')], ['all', tr('Logs')]]}>
        <TabsContent active={active} value="run">
          {active === 'run' && <TaskCards tasks={live.tasks} actions={actions} handlers={handlers.items} query={query} onQuery={setQuery} onShowLogs={() => choose('all')} />}
        </TabsContent>
        <TabsContent active={active} value="all">
          {active === 'all' && logTable()}
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** The pause and resume of a running task go through the engine; a paused task is still "active" (it holds its place and its steps). */
const isActive = (status: string | null) => status === 'in progress' || status === 'paused'

interface Item {
  key: string
  name: string
  description: string
  category: string
  task: Task | null
  action: Action | null
}

/**
 * The Tasks tab: the tasks in EXPANDABLE categories (a header with the category and the number of its tasks, a click folds it), each task a full-width card: the name, a short
 * description, the status (with the progress and the step while it runs) and, at the end, the buttons: run, run again, pause, resume, stop, remove. A click on the card opens the
 * edit page of the task. A curated action that never ran has no task yet: it is a card with Run only.
 */
function TaskCards({ tasks, actions, handlers, query, onQuery, onShowLogs }: { tasks: Task[]; actions: ReturnType<typeof useAdminList<Action>>; handlers: HandlerInfo[]; query: string; onQuery: (v: string) => void; onShowLogs: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const perms = usePermissions()
  const { error, act } = useAct()
  const go = useGo()
  const [folded, setFolded] = useState<Set<string>>(new Set()) // the categories the person folded: every category is open until then
  const categoryOf = (t: Task) => handlers.find((h) => h.name === t.handler)?.category ?? 'Other'
  const actionOf = (t: Task) => actions.items.find((a) => a.name === t.handler && a.title === t.name) ?? null
  const items: Item[] = [
    ...tasks.map((t) => ({ key: t.id, name: t.name, description: t.description, category: actionOf(t)?.category ?? categoryOf(t), task: t, action: actionOf(t) })),
    ...actions.items.filter((a) => !tasks.some((t) => t.handler === a.name && t.name === a.title)).map((a) => ({ key: `action:${a.name}`, name: a.title, description: a.description, category: a.category, task: null, action: a })),
  ].filter((i) => matches(query, [i.name, i.description, i.category, i.task ? statusLabel(i.task.status) : '']))
  const categories = [...new Set(items.map((i) => i.category))].sort((a, b) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b)))

  const toggle = (c: string) => setFolded((f) => { const n = new Set(f); if (n.has(c)) n.delete(c); else n.add(c); return n })
  const run = async (i: Item) => {
    if (i.action) {
      // a curated action asks first (red when it wipes data), then runs on its one task row
      const title = tr(i.action.title)
      if (!(await confirm({ title: tr('Run "{title}"?', { title }), description: i.action.confirm ? tr(i.action.confirm) : '', action: tr('Run'), destructive: i.action.dangerous }))) return
      await act(() => adminApi('POST', `/tasks/actions/${i.action!.name}/run`, 'screen.adminTasks'), () => toast.show({ title: tr('"{title}" started', { title }), kind: 'success', action: { label: tr('Show in Logs'), onClick: onShowLogs } }))
    } else if (i.task) await act(() => adminApi('POST', `/tasks/${i.task!.id}/run`, 'screen.adminTasks'), () => toast.info(tr('Task started')))
  }
  const edit = async (i: Item) => {
    if (i.task) return go(`/app/admin/tasks/${i.task.id}/edit`)
    if (!i.action) return
    let row: Task | null = null
    await act(async () => { row = await adminApi<Task>('POST', `/tasks/actions/${i.action!.name}/open`, 'screen.adminTasks') }, () => { if (row) go(`/app/admin/tasks/${(row as Task).id}/edit`) })
  }
  const post = (t: Task, what: 'pause' | 'resume') => void act(() => adminApi('POST', `/tasks/${t.id}/${what}`, 'screen.adminTasks'))
  const stop = async (t: Task) => {
    if (await confirm({ title: tr('Stop the task?'), description: tr('Stop the task "{name}"?', { name: t.name }), action: tr('Stop'), destructive: true })) await act(() => adminApi('POST', `/tasks/${t.id}/cancel`, 'screen.adminTasks'))
  }
  const remove = async (t: Task) => {
    if (await confirm({ title: tr('Delete the task?'), description: tr('Delete the task "{name}"?', { name: t.name }), action: tr('Delete'), destructive: true })) await act(() => adminApi('DELETE', `/tasks/${t.id}`, 'screen.adminTasks'), () => toast.success(tr('Task deleted')))
  }
  const btn = (testid: string, icon: string, label: string, onClick: () => void, opts: { variant?: 'outline' | 'destructive' | 'default'; disabled?: boolean } = {}) => (
    <Button variant={opts.variant ?? 'outline'} size="icon-sm" iconLeft={icon} title={label} aria-label={label} disabled={opts.disabled} data-testid={testid} onClick={onClick} />
  )

  return (
    <>
      <ErrorBanner error={actions.error} />
      <ErrorBanner error={error} />
      <div className="adm-task-toolbar"><SearchInput value={query} onChange={onQuery} placeholder={tr('Search tasks…')} aria-label={tr('Search tasks…')} data-testid="adm-search" /></div>
      <div className="adm-task-groups" data-testid="adm-task-groups">
        {categories.map((category) => {
          const list = items.filter((i) => i.category === category).sort((a, b) => a.name.localeCompare(b.name))
          const open = !folded.has(category)
          return (
            <section key={category} className="adm-task-group" data-testid="adm-task-group" data-category={category}>
              <button type="button" className="adm-task-group-head" aria-expanded={open} data-testid="adm-group" data-category={category} onClick={() => toggle(category)}>
                <AdminIcon name={open ? 'chevron-down' : 'chevron-right'} />
                <strong>{tr(category)}</strong>
                <span className="adm-muted">{list.length}</span>
              </button>
              {open && list.map((i) => {
                const t = i.task
                const status = t?.status ?? null
                const activeNow = isActive(status)
                const dangerous = !!i.action?.dangerous
                // a handler disabled here (loco_admin `HandlerDef::disabled`, for example the seed tasks on production): listed, greyed out with the reason, no Run
                const off = i.action?.disabled ?? (t ? handlers.find((h) => h.name === t.handler)?.disabled : null) ?? null
                const canOpen = !!t || (!!i.action && perms.can('system.tasks.edit')) // an action that never ran has no row yet: opening it makes the row
                return (
                  <Card key={i.key} className={'adm-task-card' + (canOpen ? ' adm-task-card--link' : '') + (off ? ' adm-task-card--disabled' : '')} data-testid="adm-task-card" data-disabled={off ? 'true' : 'false'} data-name={i.name} data-action={i.action?.name ?? ''} data-status={status ?? 'never'} data-category={category}
                    onClick={canOpen ? () => void edit(i) : undefined} role={canOpen ? 'link' : undefined} tabIndex={canOpen ? 0 : undefined} onKeyDown={canOpen ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) void edit(i) } : undefined}>
                    <div className="adm-task-main">
                      <strong data-testid="adm-task-name">{tr(i.name)}</strong>
                      {i.description && <span className="adm-muted adm-clip adm-task-short" title={tr(i.description)}>{tr(i.description)}</span>}
                    </div>
                    <div className="adm-task-state">
                      {off && <Badge variant="secondary" title={tr(off)} data-testid="adm-task-disabled">{tr(off)}</Badge>}
                      {status === null ? <span className="adm-muted">{tr('Never run')}</span> : (
                        <>
                          <Badge variant={statusVariant(status)} data-testid="adm-status">{statusLabel(status)}</Badge>
                          <span className="adm-muted">{tr('Runs')}: <span data-testid="adm-runs">{t!.runs}</span></span>
                        </>
                      )}
                      {t && activeNow && (
                        <div className="adm-task-progress">
                          <Progress value={t.progress * 100} label={tr('Progress')} size="sm" showValue />
                          {lastStep(t) && <div className="adm-muted adm-step" title={lastStep(t)} data-testid="adm-step">{lastStep(t)}</div>}
                        </div>
                      )}
                      {t?.error && <div className="adm-muted adm-clip" title={t.error} data-testid="adm-task-error">{t.error}</div>}
                    </div>
                    {/* the buttons do not open the edit page */}
                    <div className="adm-task-buttons" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      {perms.can('system.tasks.run') && !activeNow && !off && btn('adm-run', status === null || status === 'pending' ? 'play' : 'refresh-cw', status === null || status === 'pending' ? tr('Run') : tr('Run again'), () => void run(i), { variant: dangerous ? 'destructive' : 'outline' })}
                      {perms.can('system.tasks.run') && status === 'in progress' && btn('adm-pause', 'pause', tr('Pause'), () => post(t!, 'pause'))}
                      {perms.can('system.tasks.run') && status === 'paused' && btn('adm-resume', 'play', tr('Resume'), () => post(t!, 'resume'))}
                      {perms.can('system.tasks.cancel') && t && (activeNow || status === 'pending') && btn('adm-stop', 'square', tr('Stop'), () => void stop(t))}
                      {perms.can('system.tasks.remove') && t && !activeNow && btn('adm-delete', 'trash-2', tr('Delete'), () => void remove(t), { variant: 'destructive' })}
                    </div>
                  </Card>
                )
              })}
            </section>
          )
        })}
        {!categories.length && <p className="adm-empty" data-testid="adm-empty">{tr('No tasks.')}</p>}
      </div>
    </>
  )
}

type Kind = 'none' | 'delay' | 'interval' | 'cron'
const kindOf = (s: Schedule | null): Kind => (s ? s.type : 'none')
const valueOf = (s: Schedule | null) => (s ? String(s.value) : '')
function buildSchedule(kind: Kind, value: string): { schedule: Schedule | null } | { error: string } {
  const number = () => (/^\d+$/.test(value.trim()) ? Number(value.trim()) : null)
  if (kind === 'delay') {
    const n = number()
    return n === null ? { error: tr('Enter a whole number of seconds (0 or more).') } : { schedule: { type: 'delay', value: n } }
  }
  if (kind === 'interval') {
    const n = number()
    if (n === null) return { error: tr('Enter a whole number of seconds (0 or more).') }
    return n === 0 ? { error: tr('The interval must be at least 1 second.') } : { schedule: { type: 'interval', value: n } }
  }
  if (kind === 'cron') return value.trim() ? { schedule: { type: 'cron', value: value.trim() } } : { error: tr('Enter a cron expression, e.g. */5 * * * *') }
  return { schedule: null }
}

export function TaskForm({ existing, onClose, onDone }: { existing: Task | null; onClose: () => void; onDone: () => void }) {
  const editing = !!existing
  const running = existing?.status === 'in progress'
  const handlers = useAdminList<HandlerInfo>('task-handlers', '/tasks/handlers', 'screen.adminTasks')
  const [name, setName] = useState(existing?.name ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [handler, setHandler] = useState(existing?.handler ?? '')
  const original = existing?.schedule ?? null
  const [kind, setKind] = useState<Kind>(kindOf(original))
  const [value, setValue] = useState(valueOf(original))
  const [payload, setPayload] = useState(existing ? JSON.stringify(existing.payload ?? {}, null, 2) : '{}')
  const { error, setError, act } = useAct()
  const chosenHandler = handler || handlers.items[0]?.name || '' // the first handler is the default of a new task

  const submit = () => {
    let payloadValue: unknown
    try {
      payloadValue = JSON.parse(payload.trim() || '{}')
    } catch (e) {
      return setError(tr('The payload is not valid JSON: {error}', { error: e instanceof Error ? e.message : String(e) }))
    }
    const built = buildSchedule(kind, value)
    if ('error' in built) return setError(built.error)
    const body: Record<string, unknown> = { name, description, handler: chosenHandler, payload: payloadValue }
    const changed = JSON.stringify(built.schedule) !== JSON.stringify(original)
    void act(() => {
      if (!existing) return adminApi('POST', '/tasks', 'screen.adminTasks', { ...body, schedule: built.schedule })
      if (changed) body.schedule = built.schedule
      // a running task accepts only the name and the description
      return adminApi('PUT', `/tasks/${existing.id}`, 'screen.adminTasks', running ? { name, description } : body)
    }, onDone)
  }

  return (
    <FormPage title={editing ? tr('Edit task') : tr('New task')} data-testid="adm-task-page">
      <Form className="adm-form" onSubmit={submit}>
        <ErrorBanner error={error} />
        {running && <p className="adm-muted">{tr('The task is running — only its name and description can be changed.')}</p>}
        <Field label={tr('Name')}><Input maxLength={120} data-testid="adm-task-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tr('Description')}><Input data-testid="adm-task-description" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label={tr('Handler')} description={tr("The function in the service's code that does the work.")}>
          <SelectControl disabled={running} data-testid="adm-task-handler" value={chosenHandler} onChange={(e) => setHandler(e.target.value)}>
            {handlers.items.map((h) => <option key={h.name} value={h.name} disabled={!!h.disabled && h.name !== chosenHandler}>{`${h.name} — ${tr(h.description)}${h.disabled ? ` (${tr(h.disabled)})` : ''}`}</option>)}
          </SelectControl>
        </Field>
        <Field label={tr('Schedule')}>
          <SelectControl disabled={running} data-testid="adm-task-schedule" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="none">{editing ? tr('Manual only') : tr('Run now, once')}</option>
            <option value="delay">{tr('Once, after N seconds')}</option>
            <option value="interval">{tr('Repeat every N seconds')}</option>
            <option value="cron">{tr('Cron (UTC)')}</option>
          </SelectControl>
        </Field>
        {kind !== 'none' && (
          <Field label={kind === 'cron' ? tr('Cron expression') : tr('Seconds')} description={kind === 'cron' ? tr('5 fields: minute hour day month weekday, e.g. */5 * * * *') : tr('A whole number of seconds')}>
            <Input disabled={running} data-testid="adm-task-schedule-value" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        <Field label={tr('Payload (JSON)')} description={tr('Arguments for the handler.')}>
          <Textarea className="adm-textarea" rows={4} spellCheck={false} disabled={running} data-testid="adm-task-payload" value={payload} onChange={(e) => setPayload(e.target.value)} />
        </Field>
        <FormActions>
          <Button variant="outline" data-testid="adm-cancel" onClick={onClose}>{tr('Cancel')}</Button>
          <Button type="submit" data-testid="adm-save">{tr('Save')}</Button>
        </FormActions>
      </Form>
    </FormPage>
  )
}

/** `/app/admin/tasks/new` and `/app/admin/tasks/<id>/edit`: creating and editing are pages of their own (the design rule of the admin, see pages/shared.tsx). */
export function AdminTaskPage({ mode }: { mode: 'new' | 'edit' }) {
  const toast = useToast()
  const back = useBackTo('/app/admin/tasks', { tab: 'run' })
  return (
    <ItemPage<Task> mode={mode} title={mode === 'new' ? tr('New task') : tr('Edit task')} list={tr('Tasks')} listHref="/app/admin/tasks" permission={mode === 'new' ? 'system.tasks.create' : 'system.tasks.edit'} path={(id) => `/tasks/${id}`} from="screen.adminTasks">
      {(existing) => <TaskForm key={existing?.id ?? 'new'} existing={existing} onClose={back} onDone={() => { toast.success(tr('Task saved')); back() }} />}
    </ItemPage>
  )
}

/** The page of the route; an extension may wrap or replace it (`defineAdminExtension({ pages: { tasks } })`). */
export const AdminTasks = overridable('tasks', AdminTasksCore)
