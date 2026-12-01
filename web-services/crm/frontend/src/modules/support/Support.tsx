// The support desk screens (legacy: pages/support): the list, a ticket, the create and edit pages. The contract has no creation time on a ticket, so the legacy "SLA age" line is not shown.
import { Link, useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, CircleAlert, CircleCheck, LifeBuoy, Timer } from 'lucide-react'
import type { Ticket } from '../../../shared/schemas'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { Badge, Button, Card, DataTable, DeleteButton, DetailList, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, LoadError, Loading, PageHeader, Select, StatCard, StatGrid, Textarea, type Column } from '../../components/ui/kit'
import type { LinkProps } from '@tanstack/react-router'

const PRIORITIES: [string, string][] = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]
const STATUSES: [string, string][] = [['open', 'Open'], ['in_progress', 'In progress'], ['resolved', 'Resolved'], ['closed', 'Closed']]
const labelFor = (options: [string, string][], value: string) => {
  const hit = options.find(([v]) => v === value)
  return hit ? tr(hit[1]) : value
}
const statusTone = (s: string) => (s === 'open' ? 'info' : s === 'in_progress' ? 'warning' : s === 'resolved' ? 'success' : 'secondary')
const priorityIcon = (p: string) => (p === 'high' ? <ArrowUp size={14} /> : p === 'low' ? <ArrowDown size={14} /> : <ArrowRight size={14} />)

export function TicketList() {
  const q = useCrm<Ticket[]>('/support')
  const [priority, setPriority] = useState('')
  const rows = q.data ?? []
  const view = useMemo(() => (priority ? rows.filter((t) => t.priority === priority) : rows), [rows, priority])
  const columns: Column<Ticket>[] = [
    { key: 'ticket', label: tr('Ticket'), render: (t) => t.title, sort: (t) => t.title.toLowerCase() },
    { key: 'status', label: tr('Status'), render: (t) => <Badge tone={statusTone(t.status)} data-testid="ticket-status">{labelFor(STATUSES, t.status)}</Badge>, sort: (t) => t.status, facet: (t) => t.status },
    { key: 'priority', label: tr('Priority'), render: (t) => <span className="ui-labeled">{priorityIcon(t.priority)}{labelFor(PRIORITIES, t.priority)}</span>, sort: (t) => ['low', 'medium', 'high'].indexOf(t.priority) },
  ]
  const count = (s: string) => rows.filter((t) => t.status === s).length
  return (
    <>
      <PageHeader title={tr('Support tickets')} description={tr('Customer issues and requests logged by your team.')}>
        <LinkButton to="/app/support/new" variant="default" data-testid="new-ticket">{tr('New ticket')}</LinkButton>
      </PageHeader>
      {q.isPending && <Loading what="tickets" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && rows.length === 0 && <EmptyState title={tr('No tickets yet')} description={tr('Create the first ticket to get started.')} />}
      {q.data && rows.length > 0 && (
        <div className="stack">
          <StatGrid>
            <StatCard label={tr('All tickets')} value={rows.length} icon={<LifeBuoy size={18} />} testid="stat-all" />
            <StatCard label={tr('Open')} value={count('open')} icon={<CircleAlert size={18} />} tone="info" testid="stat-open" />
            <StatCard label={tr('In progress')} value={count('in_progress')} icon={<Timer size={18} />} tone="warning" testid="stat-doing" />
            <StatCard label={tr('Resolved')} value={count('resolved')} icon={<CircleCheck size={18} />} tone="success" testid="stat-resolved" />
          </StatGrid>
          <div className="inline-form">
            <label className="ui-label" htmlFor="tickets-priority">{tr('Priority')}</label>
            <Select id="tickets-priority" data-testid="tickets-priority" value={priority} onChange={(e) => setPriority(e.target.value)} options={[{ value: '', label: tr('All') }, ...PRIORITIES.map(([value, label]) => ({ value, label: tr(label) }))]} />
          </div>
          <DataTable id="tickets" label={tr('Support tickets')} columns={columns} rows={view} rowId={(t) => t.id} href={(t) => ({ to: '/app/support/$id', params: { id: t.id } })} searchText={(t) => `${t.title} ${t.description} ${t.status} ${t.priority}`} placeholder={tr('Filter tickets…')} entity="tickets" />
        </div>
      )}
    </>
  )
}

const DEFAULT_PRIORITY = 'medium'
const DEFAULT_STATUS = 'open'

interface TicketValues {
  title: string
  description: string
  priority: string
  status: string
}

function TicketForm({ initial, submitLabel, onSave, pending, error, cancel }: { initial?: Ticket; submitLabel: string; onSave: (v: TicketValues) => void; pending: boolean; error: string | null; cancel: LinkProps }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [priority, setPriority] = useState<string>(initial?.priority ?? DEFAULT_PRIORITY)
  const [status, setStatus] = useState<string>(initial?.status ?? DEFAULT_STATUS)
  const [submitted, setSubmitted] = useState(false)
  const titleError = submitted && !title.trim() ? tr('Title is required.') : null
  const descriptionError = submitted && !description.trim() ? tr('Description is required.') : null
  const submit = () => {
    setSubmitted(true)
    if (!title.trim() || !description.trim()) return
    onSave({ title, description, priority, status })
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Title')} id="ticket-title" error={titleError}>
          <Input id="ticket-title" data-testid="ticket-title" placeholder={tr('Cannot sign in')} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={tr('Description')} id="ticket-description" error={descriptionError}>
          <Textarea id="ticket-description" data-testid="ticket-description" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={tr('Priority')} id="ticket-priority">
          <Select id="ticket-priority" data-testid="ticket-priority" value={priority} onChange={(e) => setPriority(e.target.value)} options={PRIORITIES.map(([value, label]) => ({ value, label: tr(label) }))} />
        </Field>
        {initial && (
          <Field label={tr('Status')} id="ticket-status">
            <Select id="ticket-status" data-testid="ticket-status" value={status} onChange={(e) => setStatus(e.target.value)} options={STATUSES.map(([value, label]) => ({ value, label: tr(label) }))} />
          </Field>
        )}
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <Link {...cancel} className="ui-button ui-button-outline ui-button-md" data-testid="cancel">{tr('Cancel')}</Link>
      </FormActions>
    </Form>
  )
}

export function TicketDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<Ticket>(`/support/${id}`)
  const remove = useAct(() => crm('DELETE', `/support/${id}`), { ok: 'Ticket deleted', done: () => void navigate({ to: '/app/support' }), quiet: true })
  const setStatus = useAct((status: string) => crm<Ticket>('PATCH', `/support/${id}`, { status }), { ok: 'Status updated', quiet: true })
  if (q.isPending) return <Loading what="ticket" />
  if (q.error) return <LoadError error={q.error} />
  const t = q.data!
  return (
    <>
      <PageHeader title={t.title} description={tr('Ticket details')}>
        <Badge data-testid="ticket-status-badge">{labelFor(STATUSES, t.status)}</Badge>
        <LinkButton to="/app/support">{tr('Back')}</LinkButton>
        <LinkButton to="/app/support/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this ticket?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card>
        <DetailList rows={[[tr('Priority'), labelFor(PRIORITIES, t.priority)], [tr('Description'), <span className="pre-wrap">{t.description}</span>]]} />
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

export function TicketNew() {
  const navigate = useNavigate()
  const create = useAct((v: TicketValues) => crm<Ticket>('POST', '/support', { title: v.title, description: v.description, priority: v.priority }), { ok: 'Ticket created', done: (t) => void navigate({ to: '/app/support/$id', params: { id: t.id } }), quiet: true })
  return (
    <>
      <PageHeader title={tr('New ticket')} description={tr('Log a customer issue or request.')} />
      <TicketForm submitLabel={tr('Create ticket')} onSave={(v) => create.run(v)} pending={create.pending} error={create.error} cancel={{ to: '/app/support' }} />
    </>
  )
}

export function TicketEdit({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<Ticket>(`/support/${id}`)
  const save = useAct((v: TicketValues) => crm<Ticket>('PUT', `/support/${id}`, v), { ok: 'Ticket updated', done: (t) => void navigate({ to: '/app/support/$id', params: { id: t.id } }), quiet: true })
  return (
    <>
      <PageHeader title={tr('Edit ticket')} description={tr('Update this ticket.')} />
      {q.isPending && <Loading what="ticket" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && <TicketForm initial={q.data} submitLabel={tr('Save changes')} onSave={(v) => save.run(v)} pending={save.pending} error={save.error} cancel={{ to: '/app/support/$id', params: { id } }} />}
    </>
  )
}
