// Automation rules: "when this happens and this holds, then do that". The backend runs them (backend/src/services/engine.rs); the list shows what they did. Routes: /app/automation, /new, /$id, /$id/edit.
import { Link, useNavigate, useParams, type LinkProps } from '@tanstack/react-router'
import { Circle, CircleCheck, Workflow, Zap } from 'lucide-react'
import { useState } from 'react'
import { LEAD_STAGES, type AutomationRule, type RuleRun, type Team, type Trigger } from '../../../shared/schemas'
import { Badge, Button, Card, CardHeader, DataTable, DeleteButton, DetailList, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Select, StatCard, StatGrid, Textarea, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr, trPlural } from '../../core/i18n'
import { fmtStamp } from '../wiki/format'

const TRIGGER_LABELS: [Trigger, string][] = [['lead_created', 'A new lead arrives'], ['stage_changed', 'A lead changes its stage'], ['lead_changed', 'A lead starts to match the condition'], ['lead_idle', 'Nobody changed an open lead for some days']]
const FIELDS: [string, string][] = [['always', 'Any lead'], ['lead_status', 'Lead status'], ['qualification_score', 'Qualification score']]
const OPERATORS: [string, string][] = [['equals', 'is'], ['not_equals', 'is not'], ['greater_than', 'is greater than'], ['less_than', 'is less than']]
const ACTIONS: [string, string][] = [['set_lead_status', 'Set lead status'], ['assign_owner', 'Assign lead owner'], ['create_task', 'Create task'], ['notify_telegram', 'Send to Telegram'], ['notify_email', 'Send an e-mail']]

const labelFor = (options: [string, string][], value: string) => {
  const hit = options.find(([v]) => v === value)
  return hit ? tr(hit[1]) : value.replace(/_/g, ' ')
}
export const triggerText = (r: Pick<AutomationRule, 'trigger' | 'days'>) => (r.trigger === 'lead_idle' ? trPlural('No changes for {n} day', 'No changes for {n} days', r.days) : labelFor(TRIGGER_LABELS, r.trigger))
export const conditionText = (c: AutomationRule['condition']) => c.field === 'always' ? tr('Any lead') : `${labelFor(FIELDS, c.field)} ${labelFor(OPERATORS, c.operator)} ${c.field === 'lead_status' ? tr(c.value) : c.value}`
export const actionText = (a: AutomationRule['action']) => {
  const verb = a.kind === 'set_lead_status' ? tr('Set lead status to') : a.kind === 'assign_owner' ? tr('Assign lead to') : a.kind === 'create_task' ? tr('Create task') : a.kind === 'notify_telegram' ? tr('Send to Telegram') : a.kind === 'notify_email' ? tr('Send an e-mail to') : a.kind
  return `${verb.replace(/:$/, '')}: ${a.kind === 'set_lead_status' ? tr(a.value) : a.value}`
}
const useId = () => (useParams({ strict: false }) as { id: string }).id
const enabledBadge = (on: boolean) => <Badge tone={on ? 'success' : 'secondary'} data-testid="rule-state">{on ? tr('Enabled') : tr('Disabled')}</Badge>

export function RulesList() {
  const q = useCrm<AutomationRule[]>('/automation')
  const toggle = useAct((r: AutomationRule) => crm<AutomationRule>('POST', `/automation/${r.id}/${r.enabled ? 'disable' : 'enable'}`), { ok: 'Rule updated' })
  const columns: Column<AutomationRule>[] = [
    { key: 'name', label: tr('Name'), render: (r) => r.name, sort: (r) => r.name.toLowerCase() },
    { key: 'when', label: tr('When'), render: (r) => <span className="muted">{triggerText(r)}{r.condition.field !== 'always' && <><br />{conditionText(r.condition)}</>}</span> },
    { key: 'then', label: tr('Then'), render: (r) => <span className="muted">{actionText(r.action)}</span> },
    { key: 'status', label: tr('Status'), render: (r) => enabledBadge(r.enabled), sort: (r) => (r.enabled ? 1 : 0), facet: (r) => (r.enabled ? tr('Enabled') : tr('Disabled')) },
    {
      key: 'switch',
      label: '',
      render: (r) => (
        <Button variant="outline" size="sm" role="switch" aria-checked={r.enabled} aria-label={r.enabled ? tr('Disable') : tr('Enable')} data-testid="rule-switch" disabled={toggle.pending} onClick={() => toggle.run(r)}>
          {r.enabled ? tr('Disable') : tr('Enable')}
        </Button>
      ),
    },
  ]
  const rows = q.data ?? []
  const enabled = rows.filter((r) => r.enabled).length
  return (
    <>
      <PageHeader title={tr('Automation')} description={tr('Rules that react to leads: assign an owner, make a task, write to Telegram.')}>
        <LinkButton variant="default" to="/app/automation/new" data-testid="new-rule">{tr('New rule')}</LinkButton>
      </PageHeader>
      {q.isPending && <Loading what="rules" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && rows.length === 0 && <EmptyState title={tr('No rules yet')} description={tr('Create the first rule to automate repetitive work.')} />}
      {q.data && rows.length > 0 && (
        <>
          <StatGrid>
            <StatCard label={tr('Rules')} value={rows.length} icon={<Workflow size={18} />} />
            <StatCard label={tr('Enabled')} value={enabled} icon={<Zap size={18} />} tone="success" />
            <StatCard label={tr('Disabled')} value={rows.length - enabled} icon={<Circle size={18} />} />
          </StatGrid>
          <DataTable id="rules" label={tr('Automation rules')} columns={columns} rows={rows} rowId={(r) => r.id} href={(r) => ({ to: '/app/automation/$id', params: { id: r.id } })} searchText={(r) => `${r.name} ${conditionText(r.condition)} ${actionText(r.action)}`} placeholder={tr('Filter rules…')} entity="rules" />
          <Runs />
        </>
      )}
    </>
  )
}

/** What the rules did, newest first (asked again while the page is open). */
function Runs({ ruleId }: { ruleId?: string }) {
  const q = useCrm<RuleRun[]>('/automation-runs', undefined, { refetchInterval: 10_000 })
  if (!q.data) return q.error ? <LoadError error={q.error} /> : null
  const rows = q.data.filter((r) => !ruleId || r.rule_id === ruleId).slice(0, 20)
  return (
    <Card data-testid="rule-runs">
      <CardHeader title={tr('What the rules did')} description={rows.length ? undefined : tr('Nothing yet. The rules answer new events, not the leads that are already there.')} />
      {rows.length > 0 && (
        <ul className="crm-log">
          {rows.map((r) => (
            <li key={r.id} data-testid="rule-run" data-ok={r.ok}>
              <Badge tone={r.ok ? 'success' : 'destructive'}>{r.ok ? tr('Done') : tr('Failed')}</Badge>
              <span className="crm-log-text"><strong>{r.rule_name}</strong> · {r.lead_exists ? <Link to="/app/leads/$id" params={{ id: r.lead_id }}>{r.lead_name}</Link> : r.lead_name} · {tr(r.detail)}</span>
              <time className="muted" dateTime={r.created_at}>{fmtStamp(r.created_at)}</time>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function RuleDetail() {
  const id = useId()
  const navigate = useNavigate()
  const rule = useCrm<AutomationRule>(`/automation/${id}`)
  const remove = useAct(() => crm('DELETE', `/automation/${id}`), { ok: 'Rule deleted', quiet: true, done: () => void navigate({ to: '/app/automation' }) })
  const toggle = useAct((enable: boolean) => crm<AutomationRule>('POST', `/automation/${id}/${enable ? 'enable' : 'disable'}`), { ok: 'Rule updated', quiet: true })
  if (rule.isPending) return <Loading what="rule" />
  if (rule.error) return <LoadError error={rule.error} />
  const r = rule.data
  return (
    <>
      <PageHeader title={r.name} description={tr('Automation rule')}>
        {enabledBadge(r.enabled)}
        <LinkButton to="/app/automation">{tr('Back')}</LinkButton>
        <Button variant="outline" data-testid="toggle" disabled={toggle.pending} onClick={() => toggle.run(!r.enabled)}>{r.enabled ? tr('Disable') : tr('Enable')}</Button>
        <LinkButton to="/app/automation/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this rule?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card><DetailList rows={[[tr('When'), triggerText(r)], [tr('If'), conditionText(r.condition)], [tr('Then'), actionText(r.action)]]} /></Card>
      <FormError error={remove.error ?? toggle.error} />
      <Runs ruleId={id} />
    </>
  )
}

interface RuleDraft {
  name: string
  trigger: Trigger
  days: number
  condition: AutomationRule['condition']
  action: AutomationRule['action']
}

const stageOptions = () => LEAD_STAGES.map((s) => ({ value: s, label: tr(s) }))
const defaultValue = (usesStatus: boolean) => (usesStatus ? LEAD_STAGES[0] : '')

function RuleForm({ initial, submitLabel, pending, error, cancel, onSave }: { initial?: AutomationRule; submitLabel: string; pending: boolean; error: string | null; cancel: LinkProps; onSave: (d: RuleDraft) => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [trigger, setTrigger] = useState<Trigger>(initial?.trigger ?? 'lead_created')
  const [days, setDays] = useState(String(initial?.days || 7))
  const team = useCrm<Team>('/team')
  const [field, setField] = useState<string>(initial ? initial.condition.field : 'always')
  const [operator, setOperator] = useState<string>(initial ? initial.condition.operator : 'equals')
  const [condValue, setCondValue] = useState<string>(initial ? initial.condition.value : '')
  const [kind, setKind] = useState<string>(initial ? initial.action.kind : 'create_task')
  const [actionValue, setActionValue] = useState<string>(initial ? initial.action.value : '')
  const [submitted, setSubmitted] = useState(false)

  const scoreOk = /^\d+$/.test(condValue.trim()) && Number(condValue.trim()) <= 100
  const daysOk = /^\d+$/.test(days.trim()) && Number(days) >= 1 && Number(days) <= 365
  const problems = {
    name: !name.trim() ? tr('Rule name is required.') : null,
    days: trigger === 'lead_idle' && !daysOk ? tr('Enter a whole number from 1 to 365.') : null,
    value: field === 'always' ? null : !condValue.trim() ? tr('A condition value is required.') : field === 'qualification_score' && !scoreOk ? tr('Enter a whole number from 0 to 100.') : null,
    action: !actionValue.trim() ? tr('An action value is required.') : null,
  }
  const shown = (k: keyof typeof problems) => (submitted ? problems[k] : null)
  const operators = field === 'lead_status' ? OPERATORS.slice(0, 2) : OPERATORS
  const members = (team.data?.members ?? []).map((m) => ({ value: m.email, label: `${m.name} (${m.email})` }))

  const pickField = (f: string) => {
    setField(f)
    setOperator('equals')
    setCondValue(defaultValue(f === 'lead_status'))
  }
  const pickAction = (k: string) => {
    setKind(k)
    setActionValue(k === 'set_lead_status' ? LEAD_STAGES[0] : k === 'notify_email' ? (members[0]?.value ?? '') : k === 'notify_telegram' ? tr('New lead: {name}, {phone} {email}') : '')
  }
  const submit = () => {
    setSubmitted(true)
    if (Object.values(problems).some(Boolean)) return
    onSave({ name, trigger, days: trigger === 'lead_idle' ? Number(days) : 0, condition: { field: field as RuleDraft['condition']['field'], operator: operator as RuleDraft['condition']['operator'], value: condValue }, action: { kind: kind as RuleDraft['action']['kind'], value: actionValue } })
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Rule name')} id="rule-name" error={shown('name')}>
          <Input id="rule-name" data-testid="rule-name" placeholder={tr('Qualify high-scoring leads')} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </FieldGroup>
      <fieldset className="ui-fieldset">
        <legend className="ui-field-legend">{tr('When')}</legend>
        <div className="ui-field-group">
          <Field label={tr('Event')} id="rule-trigger">
            <Select id="rule-trigger" data-testid="rule-trigger" value={trigger} options={TRIGGER_LABELS.map(([v, l]) => ({ value: v, label: tr(l) }))} onChange={(e) => setTrigger(e.target.value as Trigger)} />
          </Field>
          {trigger === 'lead_idle' && (
            <Field label={tr('Days')} id="rule-days" error={shown('days')}>
              <Input id="rule-days" data-testid="rule-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
            </Field>
          )}
        </div>
      </fieldset>
      <fieldset className="ui-fieldset">
        <legend className="ui-field-legend">{tr('If')}</legend>
        <div className="ui-field-group">
          <Field label={tr('Condition')} id="rule-field">
            <Select id="rule-field" data-testid="rule-field" value={field} options={FIELDS.map(([v, l]) => ({ value: v, label: tr(l) }))} onChange={(e) => pickField(e.target.value)} />
          </Field>
          {field !== 'always' && <Field label={tr('Operator')} id="rule-operator">
            <Select id="rule-operator" data-testid="rule-operator" value={operator} options={operators.map(([v, l]) => ({ value: v, label: tr(l) }))} onChange={(e) => setOperator(e.target.value)} />
          </Field>}
          {field !== 'always' && <Field label={tr('Value')} id="rule-value" error={shown('value')}>
            {field === 'lead_status' ? (
              <Select id="rule-value" data-testid="rule-value" value={condValue} options={stageOptions()} onChange={(e) => setCondValue(e.target.value)} />
            ) : (
              <Input id="rule-value" data-testid="rule-value" type="number" min={0} max={100} step={1} placeholder={tr('80')} value={condValue} onChange={(e) => setCondValue(e.target.value)} />
            )}
          </Field>}
        </div>
      </fieldset>
      <fieldset className="ui-fieldset">
        <legend className="ui-field-legend">{tr('Then')}</legend>
        <div className="ui-field-group">
          <Field label={tr('Action')} id="rule-action">
            <Select id="rule-action" data-testid="rule-action" value={kind} options={ACTIONS.map(([v, l]) => ({ value: v, label: tr(l) }))} onChange={(e) => pickAction(e.target.value)} />
          </Field>
          <Field label={kind === 'set_lead_status' ? tr('Stage') : kind === 'assign_owner' ? tr('Owner') : kind === 'create_task' ? tr('Task title') : kind === 'notify_email' ? tr('To') : tr('Message')} id="rule-action-value" error={shown('action')} description={kind === 'notify_telegram' ? tr('These words are replaced: {list}', { list: '{name} {company} {phone} {email} {stage} {owner} {note}' }) : kind === 'create_task' ? tr('The task is for the owner of the lead, due tomorrow.') : undefined}>
            {kind === 'set_lead_status' ? (
              <Select id="rule-action-value" data-testid="rule-action-value" value={actionValue} options={stageOptions()} onChange={(e) => setActionValue(e.target.value)} />
            ) : kind === 'notify_email' ? (
              <Select id="rule-action-value" data-testid="rule-action-value" value={actionValue} options={[...(members.some((m) => m.value === actionValue) ? [] : [{ value: actionValue, label: actionValue || tr('Choose a person') }]), ...members]} onChange={(e) => setActionValue(e.target.value)} />
            ) : kind === 'notify_telegram' ? (
              <Textarea id="rule-action-value" data-testid="rule-action-value" rows={3} maxLength={1000} value={actionValue} onChange={(e) => setActionValue(e.target.value)} />
            ) : (
              <Input id="rule-action-value" data-testid="rule-action-value" maxLength={200} value={actionValue} onChange={(e) => setActionValue(e.target.value)} />
            )}
          </Field>
        </div>
      </fieldset>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <Link {...cancel} className="ui-button ui-button-outline ui-button-md" data-testid="cancel">{tr('Cancel')}</Link>
      </FormActions>
    </Form>
  )
}

export function RuleNew() {
  const navigate = useNavigate()
  const create = useAct((d: RuleDraft) => crm<AutomationRule>('POST', '/automation', d), { ok: 'Rule created', quiet: true, done: (r) => void navigate({ to: '/app/automation/$id', params: { id: r.id } }) })
  return (
    <>
      <PageHeader title={tr('New rule')} description={tr('New rules start disabled; enable them from the rule page.')} />
      <RuleForm submitLabel={tr('Create rule')} pending={create.pending} error={create.error} cancel={{ to: '/app/automation' }} onSave={(d) => create.run(d)} />
    </>
  )
}

export function RuleEdit() {
  const id = useId()
  const navigate = useNavigate()
  const rule = useCrm<AutomationRule>(`/automation/${id}`)
  const save = useAct((d: RuleDraft) => crm<AutomationRule>('PUT', `/automation/${id}`, d), { ok: 'Rule updated', quiet: true, done: (r) => void navigate({ to: '/app/automation/$id', params: { id: r.id } }) })
  return (
    <>
      <PageHeader title={tr('Edit rule')} description={tr("Editing keeps the rule's enabled state.")} />
      {rule.isPending && <Loading what="rule" />}
      {rule.error && <LoadError error={rule.error} />}
      {rule.data && <RuleForm initial={rule.data} submitLabel={tr('Save changes')} pending={save.pending} error={save.error} cancel={{ to: '/app/automation/$id', params: { id } }} onSave={(d) => save.run(d)} />}
    </>
  )
}
