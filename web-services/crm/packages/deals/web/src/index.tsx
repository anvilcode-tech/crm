/**
 * @anvilcrm/deals: the UI half of the deals package. Its sidebar section "Deals": Pipeline (`/app/deals`: the numbers and a board of the open deals by
 * stage) and All deals (`/app/deals/list`: open, won and lost); one page per deal (`/app/deals/$id`, with the record tabs of other modules). It adds a
 * Deals tab to the companies and people of the core, a dashboard widget, and the settings page "Deal stages" (`/app/settings/deal-stages`).
 * It imports nothing but `@anvilcrm/web-sdk`.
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
  formatNumber,
  Input,
  Link,
  Page,
  RecordActions,
  RecordLink,
  RecordPicker,
  type RecordProps,
  type RecordRefValue,
  RecordView,
  Select,
  Stat,
  StatGrid,
  Table,
  tr,
  useCan,
  useMutation,
  useNavigate,
  useParams,
  useQuery,
  useQueryClient,
  useShell,
} from '@anvilcrm/web-sdk'
import { type FormEvent, useState } from 'react'

import { ru } from './ru.ts'

// --- the data -----------------------------------------------------------------------------------------------------------------------------------------------

type Status = 'open' | 'won' | 'lost'

interface Stage {
  id: string
  name: string
  position: number
  probability: number
  deals: number
  value_minor: number
}

interface Deal {
  id: string
  title: string
  company_id: string | null
  company: string | null
  person_id: string | null
  person: string | null
  stage_id: string | null
  stage: string | null
  probability: number | null
  status: Status
  value_minor: number
  source: string
  owner_id: string | null
  owner: string | null
  expected_on: string | null
  overdue: boolean
  note: string
  lost_reason: string
  closed_at: string | null
  created_at: string
}

interface Summary {
  open: number
  open_value_minor: number
  weighted_value_minor: number
  overdue: number
  won_month: number
  won_month_value_minor: number
  lost_month: number
}

interface Member {
  user_id: string
  name: string
}

/** the filter of the list (plural) and the badge of one closed deal */
const FILTER_LABEL: Record<Status | 'all', string> = { open: 'Open deals', won: 'Won deals', lost: 'Lost deals', all: 'All' }
const CLOSED_LABEL: Record<Status, string> = { open: 'Open deal', won: 'Deal won', lost: 'Deal lost' }
const money = (minor: number) => formatNumber(Math.round(minor / 100))

function useWs() {
  return useShell().workspace.id
}

function useStages() {
  const ws = useWs()
  return useQuery({ queryKey: ['deals', 'stages', ws], queryFn: () => api<Stage[]>('/deals/stages') })
}

function useDeals(query: Record<string, string | undefined>) {
  const ws = useWs()
  return useQuery({ queryKey: ['deals', 'list', ws, query], queryFn: () => api<Deal[]>('/deals', { query }) })
}

function useSummary() {
  const ws = useWs()
  return useQuery({ queryKey: ['deals', 'summary', ws], queryFn: () => api<Summary>('/deals/summary') })
}

function useMembers() {
  const ws = useWs()
  return useQuery({ queryKey: ['deals', 'members', ws], queryFn: () => api<Member[]>('/workspace/members') })
}

function useRefresh() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['deals'] })
    // a new deal may add a task (the tasks module answers deals.created)
    void qc.invalidateQueries({ queryKey: ['tasks'] })
  }
}

// --- small blocks ---------------------------------------------------------------------------------------------------------------------------------------

function StatusBadge({ deal }: { deal: Deal }) {
  if (deal.status === 'open') return <span className="dl-badge">{deal.stage ?? '—'}</span>
  return <span className={`dl-badge dl-badge-${deal.status}`}>{tr(CLOSED_LABEL[deal.status])}</span>
}

function Expected({ deal }: { deal: Deal }) {
  if (!deal.expected_on) return <span className="ac-muted">—</span>
  return <span className={deal.overdue ? 'dl-late' : undefined}>{formatDate(deal.expected_on)}</span>
}

function DealsTable({ rows, hide }: { rows: Deal[]; hide?: 'company' }) {
  const navigate = useNavigate()
  return (
    <Table
      rows={rows}
      rowKey={(d) => d.id}
      onRowClick={(d) => void navigate({ to: '/app/deals/$id', params: { id: d.id } })}
      columns={[
        { header: tr('Deal'), cell: (d) => <b data-testid="deal-row">{d.title}</b> },
        ...(hide === 'company' ? [] : [{ header: tr('Company'), cell: (d: Deal) => d.company ?? <span className="ac-muted">—</span> }]),
        { header: tr('Stage'), cell: (d) => <StatusBadge deal={d} /> },
        { header: tr('Value'), cell: (d) => money(d.value_minor), align: 'right' as const },
        { header: tr('Owner'), cell: (d) => d.owner ?? '—' },
        { header: tr('Expected'), cell: (d) => <Expected deal={d} /> },
      ]}
    />
  )
}

// --- the form ---------------------------------------------------------------------------------------------------------------------------------------

/** A new deal (`prefill`: the company or the person of the page it is opened on) or an edit of `deal`. */
function DealForm({ deal, prefill, onDone }: { deal?: Deal; prefill?: RecordRefValue; onDone: (id?: string) => void }) {
  const refresh = useRefresh()
  const { user } = useShell()
  const stages = useStages()
  const members = useMembers()
  const [title, setTitle] = useState(deal?.title ?? '')
  const [company, setCompany] = useState<RecordRefValue | null>(
    deal?.company_id ? { kind: 'contacts.company', id: deal.company_id } : prefill?.kind === 'contacts.company' ? prefill : null,
  )
  const [person, setPerson] = useState<RecordRefValue | null>(deal?.person_id ? { kind: 'contacts.person', id: deal.person_id } : prefill?.kind === 'contacts.person' ? prefill : null)
  const [f, setF] = useState({
    stage_id: deal?.stage_id ?? '',
    value: deal ? String(deal.value_minor / 100) : '',
    source: deal?.source ?? '',
    owner_id: deal?.owner_id ?? user.id,
    expected_on: deal?.expected_on ?? '',
    note: deal?.note ?? '',
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title,
        company_id: company?.id ?? null,
        person_id: person?.id ?? null,
        stage_id: f.stage_id || null,
        value_minor: Math.round(Number(f.value || 0) * 100),
        source: f.source,
        owner_id: f.owner_id || null,
        expected_on: f.expected_on || null,
        note: f.note,
      }
      return deal ? api<Deal>(`/deals/${deal.id}`, { method: 'PUT', body }) : api<Deal>('/deals', { body })
    },
    onSuccess: (d) => (refresh(), onDone(d.id)),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <form className="ac-form" onSubmit={submit} data-testid="deal-form">
      <div className="ac-form ac-form-row">
        <Field label={tr('Title')}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} data-testid="deal-title" />
        </Field>
        <Field label={tr('Value')}>
          <Input type="number" min={0} step="0.01" value={f.value} onChange={set('value')} data-testid="deal-value" />
        </Field>
        {(!deal || deal.status === 'open') && (
          <Field label={tr('Stage')}>
            <Select value={f.stage_id} onChange={set('stage_id')} data-testid="deal-stage">
              {!deal && <option value="">{tr('First stage')}</option>}
              {(stages.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <div className="ac-form ac-form-row">
        <Field label={tr('Company')}>
          <RecordPicker value={company} onChange={(v) => setCompany(v)} kinds={['contacts.company']} placeholder={tr('Find a company')} testid="deal-company" />
        </Field>
        <Field label={tr('Person')}>
          <RecordPicker value={person} onChange={(v) => setPerson(v)} kinds={['contacts.person']} placeholder={tr('Find a person')} testid="deal-person" />
        </Field>
      </div>
      <div className="ac-form ac-form-row">
        <Field label={tr('Owner')}>
          <Select value={f.owner_id} onChange={set('owner_id')} data-testid="deal-owner">
            {(members.data ?? []).map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={tr('Expected close')}>
          <Input type="date" value={f.expected_on} onChange={set('expected_on')} data-testid="deal-expected" />
        </Field>
        <Field label={tr('Source')}>
          <Input value={f.source} onChange={set('source')} maxLength={60} placeholder={tr('Call, site form, referral...')} />
        </Field>
      </div>
      <Field label={tr('Note')}>
        <Input value={f.note} onChange={set('note')} maxLength={2000} />
      </Field>
      <ErrorText error={save.error} />
      <div className="ag-actions">
        <Button type="submit" disabled={save.isPending} data-testid="deal-save">
          {deal ? tr('Save') : tr('Add deal')}
        </Button>
        <Button variant="ghost" onClick={() => onDone()}>
          {tr('Cancel')}
        </Button>
      </div>
    </form>
  )
}

/** Won, Lost (with a reason) and Reopen of one deal. */
function CloseActions({ deal }: { deal: Deal }) {
  const refresh = useRefresh()
  const canWrite = useCan('deals.write')
  const [losing, setLosing] = useState(false)
  const [reason, setReason] = useState('')
  const act = useMutation({
    mutationFn: (what: 'won' | 'lost' | 'reopen') => api(`/deals/${deal.id}/${what}`, { body: what === 'lost' ? { reason } : {} }),
    onSuccess: () => (setLosing(false), refresh()),
  })
  if (!canWrite) return null
  if (deal.status !== 'open')
    return (
      <>
        <Button variant="outline" onClick={() => act.mutate('reopen')} disabled={act.isPending} data-testid="deal-reopen">
          {tr('Reopen')}
        </Button>
        <ErrorText error={act.error} />
      </>
    )
  return (
    <div className="ag-actions">
      {!losing && (
        <>
          <Button onClick={() => act.mutate('won')} disabled={act.isPending} data-testid="deal-won">
            {tr('Mark won')}
          </Button>
          <Button variant="ghost" onClick={() => setLosing(true)} data-testid="deal-lost">
            {tr('Mark lost')}
          </Button>
        </>
      )}
      {losing && (
        <form
          className="ag-actions"
          onSubmit={(e) => {
            e.preventDefault()
            act.mutate('lost')
          }}
        >
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr('Why was it lost?')} maxLength={500} data-testid="deal-lost-reason" />
          <Button type="submit" variant="danger" disabled={act.isPending} data-testid="deal-lost-save">
            {tr('Mark lost')}
          </Button>
          <Button variant="ghost" onClick={() => setLosing(false)}>
            {tr('Cancel')}
          </Button>
        </form>
      )}
      <ErrorText error={act.error} />
    </div>
  )
}

// --- the pipeline ------------------------------------------------------------------------------------------------------------------------------------

function SummaryStats() {
  const summary = useSummary()
  const s = summary.data
  if (!s) return <ErrorText error={summary.error} />
  return (
    <StatGrid>
      <Stat label={tr('Open deals')} value={formatNumber(s.open)} hint={s.overdue ? tr('Overdue: {n}', { n: formatNumber(s.overdue) }) : undefined} />
      <Stat label={tr('Pipeline value')} value={money(s.open_value_minor)} />
      <Stat label={tr('Weighted value')} value={money(s.weighted_value_minor)} hint={tr('by the probability of each stage')} />
      <Stat label={tr('Won this month')} value={money(s.won_month_value_minor)} hint={tr('Deals: {n}', { n: formatNumber(s.won_month) })} />
    </StatGrid>
  )
}

function DealCard({ deal, stages }: { deal: Deal; stages: Stage[] }) {
  const refresh = useRefresh()
  const canWrite = useCan('deals.write')
  const move = useMutation({
    mutationFn: (stage_id: string) =>
      api(`/deals/${deal.id}`, {
        method: 'PUT',
        body: {
          title: deal.title,
          company_id: deal.company_id,
          person_id: deal.person_id,
          stage_id,
          value_minor: deal.value_minor,
          source: deal.source,
          owner_id: deal.owner_id,
          expected_on: deal.expected_on,
          note: deal.note,
        },
      }),
    onSuccess: refresh,
  })
  return (
    <li className="ui-card dl-card" data-testid="deal-card" data-deal={deal.id}>
      <div className="dl-card-head">
        <Link to="/app/deals/$id" params={{ id: deal.id }}>
          <b>{deal.title}</b>
        </Link>
        <span className="dl-value">{money(deal.value_minor)}</span>
      </div>
      <p className="ac-muted">{[deal.company, deal.person].filter(Boolean).join(' · ') || tr('No company')}</p>
      <p className="ac-muted">
        {deal.owner ?? '—'} · <Expected deal={deal} />
      </p>
      {canWrite && (
        <Select value={deal.stage_id ?? ''} onChange={(e) => move.mutate(e.target.value)} disabled={move.isPending} aria-label={tr('Stage')} data-testid="deal-move">
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      )}
      <ErrorText error={move.error} />
      <CloseActions deal={deal} />
    </li>
  )
}

function PipelinePage() {
  const canWrite = useCan('deals.write')
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const stages = useStages()
  const deals = useDeals({ status: 'open' })
  const all = deals.data ?? []
  const columns = stages.data ?? []
  return (
    <Page
      title={tr('Pipeline')}
      description={tr('The open deals by stage. Move a deal on, then mark it won or lost.')}
      actions={
        canWrite &&
        !adding && (
          <Button onClick={() => setAdding(true)} data-testid="deal-new">
            {tr('New deal')}
          </Button>
        )
      }
    >
      <SummaryStats />
      {adding && (
        <Card title={tr('New deal')}>
          <DealForm onDone={(id) => (setAdding(false), id && void navigate({ to: '/app/deals/$id', params: { id } }))} />
        </Card>
      )}
      <ErrorText error={stages.error ?? deals.error} />
      <div className="dl-board" data-testid="pipeline" style={{ gridTemplateColumns: `repeat(${Math.max(columns.length, 1)}, minmax(240px, 1fr))` }}>
        {columns.map((s) => {
          const rows = all.filter((d) => d.stage_id === s.id)
          return (
            <section key={s.id} className="dl-column" data-testid="pipeline-column" data-stage={s.name}>
              <header>
                <b>{s.name}</b>
                <span className="ac-muted">
                  {formatNumber(rows.length)} · {money(rows.reduce((a, d) => a + d.value_minor, 0))}
                </span>
              </header>
              <ul>
                {rows.map((d) => (
                  <DealCard key={d.id} deal={d} stages={columns} />
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      <p className="ac-muted">
        <Link to="/app/deals/list">{tr('Won and lost deals')}</Link>
      </p>
    </Page>
  )
}

function DealsListPage() {
  const [status, setStatus] = useState<Status | 'all'>('all')
  const [q, setQ] = useState('')
  const deals = useDeals({ status, q: q.trim() || undefined })
  return (
    <Page title={tr('All deals')}>
      <div className="ac-form ac-form-row">
        <Field label={tr('Status')}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as Status | 'all')} data-testid="deals-status">
            {(['all', 'open', 'won', 'lost'] as const).map((s) => (
              <option key={s} value={s}>
                {tr(FILTER_LABEL[s])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={tr('Search')}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Deal, company or person')} data-testid="deals-search" />
        </Field>
      </div>
      <ErrorText error={deals.error} />
      {deals.isSuccess && deals.data.length === 0 ? <Empty>{tr('No deals.')}</Empty> : deals.data && <DealsTable rows={deals.data} />}
    </Page>
  )
}

// --- one deal -----------------------------------------------------------------------------------------------------------------------------------------

function DealPage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const ws = useWs()
  const navigate = useNavigate()
  const refresh = useRefresh()
  const canWrite = useCan('deals.write')
  const canDelete = useCan('deals.delete')
  const [editing, setEditing] = useState(false)
  const deal = useQuery({ queryKey: ['deals', 'one', ws, id], queryFn: () => api<Deal>(`/deals/${id}`) })
  const remove = useMutation({
    mutationFn: () => api(`/deals/${id}`, { method: 'DELETE' }),
    onSuccess: () => (refresh(), void navigate({ to: '/app/deals' })),
  })
  const d = deal.data
  if (!d) return <ErrorText error={deal.error} />
  return (
    <Page
      title={d.title}
      description={d.status === 'open' ? tr('Open deal') : tr('Closed {date}', { date: d.closed_at ? formatDate(d.closed_at) : '' })}
      actions={
        <div className="ag-actions">
          <RecordActions kind="deals.deal" id={d.id} />
          {canWrite && !editing && (
            <Button variant="outline" onClick={() => setEditing(true)} data-testid="deal-edit">
              {tr('Edit')}
            </Button>
          )}
          {canDelete && (
            <Button variant="ghost" onClick={() => confirm(tr('Delete this deal?')) && remove.mutate()} data-testid="deal-delete">
              {tr('Delete')}
            </Button>
          )}
        </div>
      }
    >
      <RecordView kind="deals.deal" id={d.id}>
        {editing ? (
          <Card title={tr('Edit the deal')}>
            <DealForm deal={d} onDone={() => setEditing(false)} />
          </Card>
        ) : (
          <Card title={tr('Details')} actions={<StatusBadge deal={d} />}>
            <dl className="dl-details" data-testid="deal-details">
              <dt>{tr('Value')}</dt>
              <dd>{money(d.value_minor)}</dd>
              <dt>{tr('Company')}</dt>
              <dd>{d.company_id ? <RecordLink kind="contacts.company" id={d.company_id} showKind={false} /> : '—'}</dd>
              <dt>{tr('Person')}</dt>
              <dd>{d.person_id ? <RecordLink kind="contacts.person" id={d.person_id} showKind={false} /> : '—'}</dd>
              <dt>{tr('Owner')}</dt>
              <dd>{d.owner ?? '—'}</dd>
              <dt>{tr('Expected close')}</dt>
              <dd>
                <Expected deal={d} />
              </dd>
              {d.status === 'open' && d.probability !== null && (
                <>
                  <dt>{tr('Probability')}</dt>
                  <dd>{formatNumber(d.probability)} %</dd>
                </>
              )}
              <dt>{tr('Source')}</dt>
              <dd>{d.source || '—'}</dd>
              {d.note && (
                <>
                  <dt>{tr('Note')}</dt>
                  <dd>{d.note}</dd>
                </>
              )}
              {d.status === 'lost' && d.lost_reason && (
                <>
                  <dt>{tr('Why it was lost')}</dt>
                  <dd>{d.lost_reason}</dd>
                </>
              )}
            </dl>
            <CloseActions deal={d} />
            <ErrorText error={remove.error} />
          </Card>
        )}
      </RecordView>
    </Page>
  )
}

// --- on the pages of other modules ---------------------------------------------------------------------------------------------------------------------

/** The deals of a company or a person of the core, with "New deal" for it. */
function RecordDeals({ kind, id }: RecordProps) {
  const canWrite = useCan('deals.write')
  const [adding, setAdding] = useState(false)
  const deals = useDeals({ status: 'all', [kind === 'contacts.company' ? 'company_id' : 'person_id']: id })
  return (
    <div className="ac-form" data-testid="record-deals">
      {canWrite && !adding && (
        <div className="ag-actions">
          <Button variant="outline" onClick={() => setAdding(true)} data-testid="record-deal-new">
            {tr('New deal')}
          </Button>
        </div>
      )}
      {adding && (
        <Card title={tr('New deal')}>
          <DealForm prefill={{ kind, id }} onDone={() => setAdding(false)} />
        </Card>
      )}
      <ErrorText error={deals.error} />
      {deals.isSuccess && deals.data.length === 0 ? <Empty>{tr('No deals yet.')}</Empty> : deals.data && <DealsTable rows={deals.data} hide={kind === 'contacts.company' ? 'company' : undefined} />}
    </div>
  )
}

function PipelineWidget() {
  const summary = useSummary()
  const s = summary.data
  return (
    <Card title={tr('Pipeline')} actions={<Link to="/app/deals">{tr('Open the pipeline')}</Link>}>
      <ErrorText error={summary.error} />
      {s && (
        <dl className="dl-details" data-testid="deals-widget">
          <dt>{tr('Open deals')}</dt>
          <dd>{formatNumber(s.open)}</dd>
          <dt>{tr('Pipeline value')}</dt>
          <dd>{money(s.open_value_minor)}</dd>
          <dt>{tr('Won this month')}</dt>
          <dd>{money(s.won_month_value_minor)}</dd>
        </dl>
      )}
    </Card>
  )
}

// --- the settings -----------------------------------------------------------------------------------------------------------------------------------

interface Row {
  id?: string
  name: string
  probability: number
  deals: number
}

/** The stages of the pipeline: rename, reorder, add, remove (a stage with open deals cannot go), each with its probability. */
function StagesSettings() {
  const stages = useStages()
  const refresh = useRefresh()
  const [rows, setRows] = useState<Row[] | null>(null)
  const list: Row[] = rows ?? (stages.data ?? []).map((s) => ({ id: s.id, name: s.name, probability: s.probability, deals: s.deals }))
  const change = (i: number, patch: Partial<Row>) => setRows(list.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const swap = (i: number, j: number) => {
    const next = [...list]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    setRows(next)
  }
  const save = useMutation({
    mutationFn: () => api<Stage[]>('/deals/stages', { method: 'PUT', body: list.map((r) => ({ id: r.id ?? null, name: r.name, probability: r.probability })) }),
    onSuccess: () => (setRows(null), refresh()),
  })
  return (
    <Page title={tr('Deal stages')} description={tr('The open stages of your pipeline, in order. Won and lost are not stages: every deal ends in one of them.')}>
      <ErrorText error={stages.error} />
      <Card>
        <form
          className="ac-form"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
          data-testid="stages-form"
        >
          <ol className="dl-stages">
            {list.map((r, i) => (
              <li key={r.id ?? `new-${i}`} data-testid="stage-row">
                <Input value={r.name} onChange={(e) => change(i, { name: e.target.value })} required maxLength={60} aria-label={tr('Stage name')} data-testid="stage-name" />
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={r.probability}
                  onChange={(e) => change(i, { probability: Number(e.target.value) })}
                  aria-label={tr('Probability')}
                  className="dl-prob"
                  data-testid="stage-probability"
                />
                <span className="ac-muted">%</span>
                <Button variant="ghost" onClick={() => swap(i, i - 1)} disabled={i === 0} aria-label={tr('Up')}>
                  ↑
                </Button>
                <Button variant="ghost" onClick={() => swap(i, i + 1)} disabled={i === list.length - 1} aria-label={tr('Down')}>
                  ↓
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => setRows(list.filter((_, j) => j !== i))}
                  disabled={r.deals > 0 || list.length === 1}
                  title={r.deals > 0 ? tr('Open deals: {n}', { n: formatNumber(r.deals) }) : undefined}
                  data-testid="stage-remove"
                >
                  {tr('Remove')}
                </Button>
              </li>
            ))}
          </ol>
          <ErrorText error={save.error} />
          <div className="ag-actions">
            <Button variant="outline" onClick={() => setRows([...list, { name: '', probability: 50, deals: 0 }])} disabled={list.length >= 12} data-testid="stage-add">
              {tr('Add stage')}
            </Button>
            <Button type="submit" disabled={save.isPending || rows === null} data-testid="stages-save">
              {tr('Save')}
            </Button>
            {rows !== null && (
              <Button variant="ghost" onClick={() => setRows(null)}>
                {tr('Cancel')}
              </Button>
            )}
          </div>
        </form>
      </Card>
    </Page>
  )
}

export default defineModule({
  id: 'deals',
  label: 'Deals',
  nav: [
    { to: '/app/deals', label: 'Pipeline', icon: 'deals', permission: 'deals.read' },
    { to: '/app/deals/list', label: 'All deals', icon: 'documents', permission: 'deals.read' },
  ],
  routes: [
    { path: 'deals', component: PipelinePage },
    { path: 'deals/list', component: DealsListPage },
    { path: 'deals/$id', component: DealPage },
  ],
  widgets: [{ id: 'pipeline', component: PipelineWidget, permission: 'deals.read' }],
  extends: [{ place: 'record.tabs', id: 'deals', kinds: ['contacts.company', 'contacts.person'], label: 'Deals', component: RecordDeals, permission: 'deals.read' }],
  settings: [{ path: 'deal-stages', label: 'Deal stages', component: StagesSettings, permission: 'deals.settings' }],
  translations: { ru },
})
