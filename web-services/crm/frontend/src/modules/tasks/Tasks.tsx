// The tasks screens: the list, a task, the create and edit pages (legacy: pages/tasks).
import { useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { CircleCheck, Circle, Timer, ArrowDown, ArrowRight, ArrowUp, ListChecks } from 'lucide-react'
import type { Task } from '../../../shared/schemas'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { Badge, Button, Card, DataTable, DeleteButton, DetailList, EmptyState, LinkButton, LoadError, Loading, PageHeader, Person, Select, StatCard, StatGrid, orDash, type Column } from '../../components/ui/kit'
import { PRIORITIES, STATUSES, labelFor, taskCode } from './common'
import { TaskForm, type TaskValues } from './TaskForm'

const statusIcon = (s: string) => (s === 'in_progress' ? <Timer size={14} /> : s === 'done' ? <CircleCheck size={14} /> : <Circle size={14} />)
const priorityIcon = (p: string) => (p === 'high' ? <ArrowUp size={14} /> : p === 'low' ? <ArrowDown size={14} /> : <ArrowRight size={14} />)
const Labeled = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => <span className="ui-labeled">{icon}{children}</span>

export function TaskList() {
  const q = useCrm<Task[]>('/tasks')
  const [priority, setPriority] = useState('')
  const rows = q.data ?? []
  const view = useMemo(() => (priority ? rows.filter((t) => t.priority === priority) : rows), [rows, priority])
  const columns: Column<Task>[] = [
    { key: 'code', label: tr('Task'), render: (t) => <span className="ui-cell-mono">{taskCode(t.id)}</span>, sort: (t) => taskCode(t.id) },
    { key: 'title', label: tr('Title'), render: (t) => t.title, sort: (t) => t.title.toLowerCase() },
    { key: 'status', label: tr('Status'), render: (t) => <Labeled icon={statusIcon(t.status)}>{labelFor(STATUSES, t.status)}</Labeled>, sort: (t) => t.status, facet: (t) => t.status },
    { key: 'priority', label: tr('Priority'), render: (t) => <Labeled icon={priorityIcon(t.priority)}>{labelFor(PRIORITIES, t.priority)}</Labeled>, sort: (t) => ['low', 'medium', 'high'].indexOf(t.priority) },
    { key: 'assignee', label: tr('Assignee'), render: (t) => (t.assignee?.trim() ? <Person name={t.assignee} /> : <span className="muted">{tr('Unassigned')}</span>), sort: (t) => (t.assignee ?? '').toLowerCase() },
    { key: 'due', label: tr('Due'), render: (t) => orDash(t.due_date), sort: (t) => t.due_date ?? '' },
  ]
  const count = (s: string) => rows.filter((t) => t.status === s).length
  const urgent = rows.filter((t) => t.priority === 'high' && t.status !== 'done').length
  return (
    <>
      <PageHeader title={tr('Tasks')} description={tr("Here's a list of your tasks.")}>
        <LinkButton to="/app/time-tracking" data-testid="link-time-tracking">{tr('Time tracking')}</LinkButton>
        <LinkButton to="/app/tasks/new" variant="default" data-testid="new-task">{tr('Add task')}</LinkButton>
      </PageHeader>
      {q.isPending && <Loading what="tasks" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && rows.length === 0 && <EmptyState title={tr('No tasks yet')} description={tr('Create the first task to get started.')} />}
      {q.data && rows.length > 0 && (
        <div className="stack">
          <StatGrid>
            <StatCard label={tr('All tasks')} value={rows.length} icon={<ListChecks size={18} />} hint={tr('{count} high priority open', { count: urgent })} testid="stat-all" />
            <StatCard label={tr('To do')} value={count('todo')} icon={<Circle size={18} />} tone="info" testid="stat-todo" />
            <StatCard label={tr('In progress')} value={count('in_progress')} icon={<Timer size={18} />} tone="warning" testid="stat-doing" />
            <StatCard label={tr('Done')} value={count('done')} icon={<CircleCheck size={18} />} tone="success" testid="stat-done" />
          </StatGrid>
          <div className="inline-form">
            <label className="ui-label" htmlFor="tasks-priority">{tr('Priority')}</label>
            <Select id="tasks-priority" data-testid="tasks-priority" value={priority} onChange={(e) => setPriority(e.target.value)} options={[{ value: '', label: tr('All') }, ...PRIORITIES.map(([value, label]) => ({ value, label: tr(label) }))]} />
          </div>
          <DataTable id="tasks" label={tr('Tasks')} columns={columns} rows={view} rowId={(t) => t.id} href={(t) => ({ to: '/app/tasks/$id', params: { id: t.id } })} searchText={(t) => `${taskCode(t.id)} ${t.title} ${t.assignee ?? ''} ${t.status} ${t.priority}`} placeholder={tr('Filter tasks…')} entity="tasks" />
        </div>
      )}
    </>
  )
}

export function TaskDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<Task>(`/tasks/${id}`)
  const remove = useAct(() => crm('DELETE', `/tasks/${id}`), { ok: 'Task deleted', done: () => void navigate({ to: '/app/tasks' }), quiet: true })
  const setStatus = useAct((status: string) => crm<Task>('PATCH', `/tasks/${id}`, { status }), { ok: 'Status updated', quiet: true })
  if (q.isPending) return <Loading what="task" />
  if (q.error) return <LoadError error={q.error} />
  const t = q.data!
  return (
    <>
      <PageHeader title={t.title} description={tr('Task details')}>
        <Badge data-testid="task-status-badge">{labelFor(STATUSES, t.status)}</Badge>
        <LinkButton to="/app/tasks">{tr('Back')}</LinkButton>
        <LinkButton to="/app/tasks/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this task?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card>
        <DetailList rows={[[tr('Description'), orDash(t.description)], [tr('Priority'), labelFor(PRIORITIES, t.priority)], [tr('Assignee'), orDash(t.assignee)], [tr('Due date'), orDash(t.due_date)]]} />
      </Card>
      <div className="ui-page-actions" role="group" aria-label={tr('Change status')} style={{ marginTop: 16 }}>
        {STATUSES.filter(([v]) => v !== t.status).map(([v, label]) => (
          <Button key={v} variant="outline" disabled={setStatus.pending} data-testid={`mark-${v}`} onClick={() => setStatus.run(v)}>{tr('Mark {status}', { status: tr(label).toLowerCase() })}</Button>
        ))}
      </div>
      {remove.error && <p role="alert" className="ui-field-error">{remove.error}</p>}
      {setStatus.error && <p role="alert" className="ui-field-error">{setStatus.error}</p>}
    </>
  )
}

export function TaskNew() {
  const navigate = useNavigate()
  const create = useAct((v: TaskValues) => crm<Task>('POST', '/tasks', { title: v.title, description: v.description, due_date: v.due_date, priority: v.priority, assignee: v.assignee }), {
    ok: 'Task created',
    done: (t) => void navigate({ to: '/app/tasks/$id', params: { id: t.id } }),
    quiet: true,
  })
  return (
    <>
      <PageHeader title={tr('New task')} description={tr('Create an action for your team.')} />
      <TaskForm submitLabel={tr('Create task')} onSave={(v) => create.run(v)} pending={create.pending} error={create.error} cancel={{ to: '/app/tasks' }} />
    </>
  )
}

export function TaskEdit({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<Task>(`/tasks/${id}`)
  const save = useAct((v: TaskValues) => crm<Task>('PUT', `/tasks/${id}`, v), { ok: 'Task updated', done: (t) => void navigate({ to: '/app/tasks/$id', params: { id: t.id } }), quiet: true })
  return (
    <>
      <PageHeader title={tr('Edit task')} description={tr('Update this task.')} />
      {q.isPending && <Loading what="task" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && <TaskForm initial={q.data} submitLabel={tr('Save changes')} onSave={(v) => save.run(v)} pending={save.pending} error={save.error} cancel={{ to: '/app/tasks/$id', params: { id } }} />}
    </>
  )
}
