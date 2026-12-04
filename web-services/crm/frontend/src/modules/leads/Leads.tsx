// Leads (legacy: pages/leads, modules/sales): the list, the detail page and the form of a lead. A lead is a prospect with a stage, a score and, once closed, the reason.
import { useNavigate } from '@tanstack/react-router'
import { CircleCheck, CircleX, TrendingUp, Users, Building2 } from 'lucide-react'
import { useState } from 'react'
import { LEAD_STAGES, type Lead } from '../../../shared/schemas'
import { Badge, Button, Card, DataTable, DeleteButton, DetailList, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Person, Select, StatCard, StatGrid, Textarea, orDash, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'

/** The tone of the badge of a stage. */
export const stageTone = (stage: string) => (stage === 'New' ? 'info' : stage === 'Qualified' ? 'default' : stage === 'Proposal' || stage === 'Negotiation' ? 'warning' : stage === 'Won' ? 'success' : stage === 'Lost' ? 'destructive' : 'secondary')
export const StageBadge = ({ stage }: { stage: string }) => <Badge tone={stageTone(stage)} data-testid="lead-stage">{tr(stage)}</Badge>

const columns = (): Column<Lead>[] => [
  { key: 'name', label: tr('Lead'), sort: (l) => l.name.toLowerCase(), render: (l) => <Person name={l.name} sub={l.email || l.phone} /> },
  { key: 'company', label: tr('Company'), sort: (l) => l.company.toLowerCase(), render: (l) => <span className="ui-labeled"><Building2 size={14} className="ui-icon" />{l.company}</span> },
  { key: 'stage', label: tr('Stage'), sort: (l) => LEAD_STAGES.indexOf(l.status), facet: (l) => l.status, render: (l) => <StageBadge stage={l.status} /> },
  { key: 'owner', label: tr('Owner'), sort: (l) => l.owner.toLowerCase(), render: (l) => orDash(l.owner) },
  { key: 'score', label: tr('Score'), sort: (l) => l.qualification_score, render: (l) => <span style={{ fontVariantNumeric: 'tabular-nums' }}>{l.qualification_score}</span> },
]

export function LeadsList() {
  const leads = useCrm<Lead[]>('/leads')
  const rows = leads.data ?? []
  const won = rows.filter((l) => l.status === 'Won').length
  const lost = rows.filter((l) => l.status === 'Lost').length
  return (
    <>
      <PageHeader title={tr('Leads')} description={tr('Capture, qualify and manage prospective customers.')}>
        <LinkButton to="/app/pipeline" data-testid="to-pipeline">{tr('Pipeline')}</LinkButton>
        <LinkButton to="/app/leads/new" variant="default" data-testid="new-lead">{tr('New lead')}</LinkButton>
      </PageHeader>
      {leads.isPending ? (
        <Loading what="leads" />
      ) : leads.error ? (
        <LoadError error={leads.error} />
      ) : rows.length === 0 ? (
        <EmptyState title={tr('No leads yet')} description={tr('Create the first lead to get started.')} />
      ) : (
        <div className="stack">
          <StatGrid>
            <StatCard testid="stat-all" label={tr('All leads')} value={rows.length} icon={<Users size={18} />} />
            <StatCard testid="stat-open" label={tr('Open')} value={rows.length - won - lost} icon={<TrendingUp size={18} />} tone="info" />
            <StatCard testid="stat-won" label={tr('Won')} value={won} icon={<CircleCheck size={18} />} tone="success" />
            <StatCard testid="stat-lost" label={tr('Lost')} value={lost} icon={<CircleX size={18} />} tone="destructive" />
          </StatGrid>
          <DataTable id="leads" label={tr('Leads')} columns={columns()} rows={rows} rowId={(l) => l.id} href={(l) => ({ to: '/app/leads/$id', params: { id: l.id } })} searchText={(l) => `${l.name} ${l.email} ${l.phone} ${l.company} ${l.status} ${l.owner}`} placeholder={tr('Filter leads…')} entity="leads" />
        </div>
      )}
    </>
  )
}

export function LeadDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const remove = useAct(() => crm('DELETE', `/leads/${id}`), { ok: 'Lead deleted', done: () => void navigate({ to: '/app/leads' }) })
  const lead = useCrm<Lead>(`/leads/${id}`, undefined, { enabled: !remove.pending }) // not asked again while it is being deleted (it would answer 404)
  if (lead.isPending) return <Loading what="lead" />
  if (lead.error) return <LoadError error={lead.error} />
  const l = lead.data
  const rows: [string, React.ReactNode][] = [[tr('Name'), l.name], [tr('Company'), l.company], [tr('Email'), orDash(l.email)], [tr('Phone'), orDash(l.phone)], [tr('Owner'), orDash(l.owner)], [tr('Qualification score'), l.qualification_score]]
  if (l.source) rows.push([tr('Source'), l.source === 'import' ? tr('Import') : l.source])
  if (l.note) rows.push([tr('Note'), <span style={{ whiteSpace: 'pre-line' }} data-testid="lead-note">{l.note}</span>])
  if (l.outcome_reason) rows.push([tr('Outcome reason'), l.outcome_reason])
  return (
    <>
      <PageHeader title={l.name} description={tr('Lead details')}>
        <StageBadge stage={l.status} />
        <LinkButton to="/app/leads">{tr('Back')}</LinkButton>
        <LinkButton to="/app/leads/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this lead?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card data-testid="lead-detail"><DetailList rows={rows} /></Card>
    </>
  )
}

interface LeadFields { name: string; company: string; email: string; phone: string; owner: string; note: string; status: string; score: string; reason: string }

/** The form of a lead; a new one asks for the identity only (it starts as New with score 0), an existing one also for the stage, the score and the reason. */
export function LeadForm({ initial, onSave, pending, error, submitLabel, cancelTo }: { initial?: Lead; onSave: (body: Record<string, unknown>) => void; pending: boolean; error: string | null; submitLabel: string; cancelTo: { to: '/app/leads' } | { to: '/app/leads/$id'; params: { id: string } } }) {
  const [f, setF] = useState<LeadFields>({ name: initial?.name ?? '', company: initial?.company ?? '', email: initial?.email ?? '', phone: initial?.phone ?? '', owner: initial?.owner ?? '', note: initial?.note ?? '', status: initial?.status ?? 'New', score: String(initial?.qualification_score ?? 0), reason: initial?.outcome_reason ?? '' })
  const [submitted, setSubmitted] = useState(false)
  const set = (k: keyof LeadFields) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))
  const closed = f.status === 'Won' || f.status === 'Lost'
  const score = f.score.trim() === '' || !/^\d+$/.test(f.score.trim()) ? NaN : Number(f.score)
  const errors = {
    name: !f.name.trim() ? tr('Name is required.') : null,
    company: !f.company.trim() ? tr('Company is required.') : null,
    email: !f.email.includes('@') && !(f.email.trim() === '' && f.phone.trim()) ? tr('Enter a valid email address.') : null,
    score: initial && !(score >= 0 && score <= 100) ? tr('Score must be a whole number from 0 to 100.') : null,
    reason: initial && closed && !f.reason.trim() ? tr('A reason is required for Won or Lost leads.') : null,
  }
  const submit = () => {
    setSubmitted(true)
    if (Object.values(errors).some(Boolean)) return
    const body: Record<string, unknown> = { name: f.name, company: f.company, email: f.email, phone: f.phone, owner: f.owner, note: f.note }
    if (initial) Object.assign(body, { status: f.status, qualification_score: score, outcome_reason: closed ? f.reason : null })
    onSave(body)
  }
  const e = (k: keyof typeof errors) => (submitted ? errors[k] : null)
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Full name')} id="lead-name" error={e('name')}><Input id="lead-name" data-testid="lead-name" placeholder={tr('Ada Lovelace')} value={f.name} onChange={set('name')} /></Field>
        <Field label={tr('Company')} id="lead-company" error={e('company')}><Input id="lead-company" data-testid="lead-company" placeholder={tr('Analytical Engines')} value={f.company} onChange={set('company')} /></Field>
        <Field label={tr('Email')} id="lead-email" error={e('email')}><Input id="lead-email" data-testid="lead-email" type="email" placeholder={tr('ada@example.com')} value={f.email} onChange={set('email')} /></Field>
        <Field label={tr('Phone')} id="lead-phone"><Input id="lead-phone" data-testid="lead-phone" type="tel" maxLength={40} value={f.phone} onChange={set('phone')} /></Field>
        <Field label={tr('Owner')} id="lead-owner"><Input id="lead-owner" data-testid="lead-owner" maxLength={200} value={f.owner} onChange={set('owner')} /></Field>
        <Field label={tr('Note')} id="lead-note"><Textarea id="lead-note" data-testid="lead-note-input" rows={3} maxLength={10000} value={f.note} onChange={set('note')} /></Field>
        {initial && (
          <>
            <Field label={tr('Stage')} id="lead-stage"><Select id="lead-stage" data-testid="lead-stage-select" value={f.status} onChange={set('status')} options={LEAD_STAGES.map((s) => ({ value: s, label: tr(s) }))} /></Field>
            <Field label={tr('Qualification score')} id="lead-score" description={tr('0 to 100.')} error={e('score')}><Input id="lead-score" data-testid="lead-score" type="number" min={0} max={100} value={f.score} onChange={set('score')} /></Field>
            {closed && <Field label={tr('Win / loss reason')} id="lead-reason" error={e('reason')}><Textarea id="lead-reason" data-testid="lead-reason" value={f.reason} onChange={set('reason')} /></Field>}
          </>
        )}
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <LinkButton {...cancelTo} data-testid="cancel">{tr('Cancel')}</LinkButton>
      </FormActions>
    </Form>
  )
}

export function NewLead() {
  const navigate = useNavigate()
  const create = useAct((body: Record<string, unknown>) => crm<Lead>('POST', '/leads', body), { ok: 'Lead created', quiet: true, done: (l) => void navigate({ to: '/app/leads/$id', params: { id: l.id } }) })
  return (
    <>
      <PageHeader title={tr('New lead')} description={tr('Create a prospect record.')} />
      <LeadForm onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Create lead')} cancelTo={{ to: '/app/leads' }} />
    </>
  )
}

export function EditLead({ id }: { id: string }) {
  const lead = useCrm<Lead>(`/leads/${id}`)
  const navigate = useNavigate()
  const save = useAct((body: Record<string, unknown>) => crm<Lead>('PUT', `/leads/${id}`, body), { ok: 'Lead updated', quiet: true, done: () => void navigate({ to: '/app/leads/$id', params: { id } }) })
  return (
    <>
      <PageHeader title={tr('Edit lead')} description={tr('Update this prospect record.')} />
      {lead.isPending ? <Loading what="lead" /> : lead.error ? <LoadError error={lead.error} /> : <LeadForm initial={lead.data} onSave={save.run} pending={save.pending} error={save.error} submitLabel={tr('Save changes')} cancelTo={{ to: '/app/leads/$id', params: { id } }} />}
    </>
  )
}
