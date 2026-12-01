// Automation rules: "if this, then that". Rules are stored and switched on and off; nothing runs them (as in the legacy service). Routes: /app/automation, /new, /$id, /$id/edit.
import { Link, useNavigate, useParams, type LinkProps } from '@tanstack/react-router'
import { Circle, CircleCheck, Workflow, Zap } from 'lucide-react'
import { useState } from 'react'
import { LEAD_STAGES, type AutomationRule } from '../../../shared/schemas'
import { Badge, Button, Card, DataTable, DeleteButton, DetailList, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Select, StatCard, StatGrid, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'

const FIELDS: [string, string][] = [['lead_status', 'Lead status'], ['qualification_score', 'Qualification score']]
const OPERATORS: [string, string][] = [['equals', 'is'], ['not_equals', 'is not'], ['greater_than', 'is greater than'], ['less_than', 'is less than']]
const ACTIONS: [string, string][] = [['set_lead_status', 'Set lead status'], ['assign_owner', 'Assign lead owner'], ['create_task', 'Create task']]

const labelFor = (options: [string, string][], value: string) => {
  const hit = options.find(([v]) => v === value)
  return hit ? tr(hit[1]) : value.replace(/_/g, ' ')
}
export const conditionText = (c: AutomationRule['condition']) => `${labelFor(FIELDS, c.field)} ${labelFor(OPERATORS, c.operator)} ${c.value}`
export const actionText = (a: AutomationRule['action']) => {
  const verb = a.kind === 'set_lead_status' ? tr('Set lead status to') : a.kind === 'assign_owner' ? tr('Assign lead to') : a.kind === 'create_task' ? tr('Create task') : a.kind
  return `${verb} ${a.value}`
}
const useId = () => (useParams({ strict: false }) as { id: string }).id
const enabledBadge = (on: boolean) => <Badge tone={on ? 'success' : 'secondary'} data-testid="rule-state">{on ? tr('Enabled') : tr('Disabled')}</Badge>

export function RulesList() {
  const q = useCrm<AutomationRule[]>('/automation')
  const toggle = useAct((r: AutomationRule) => crm<AutomationRule>('POST', `/automation/${r.id}/${r.enabled ? 'disable' : 'enable'}`), { ok: 'Rule updated' })
  const columns: Column<AutomationRule>[] = [
    { key: 'name', label: tr('Name'), render: (r) => r.name, sort: (r) => r.name.toLowerCase() },
    { key: 'when', label: tr('When'), render: (r) => <span className="muted">{conditionText(r.condition)}</span> },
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
      <PageHeader title={tr('Automation')} description={tr('If this, then that: rules that react to lead changes.')}>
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
        </>
      )}
    </>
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
      <Card><DetailList rows={[[tr('When'), conditionText(r.condition)], [tr('Then'), actionText(r.action)]]} /></Card>
      <FormError error={remove.error ?? toggle.error} />
    </>
  )
}

interface RuleDraft {
  name: string
  condition: AutomationRule['condition']
  action: AutomationRule['action']
}

const stageOptions = () => LEAD_STAGES.map((s) => ({ value: s, label: tr(s) }))
const defaultValue = (usesStatus: boolean) => (usesStatus ? LEAD_STAGES[0] : '')

function RuleForm({ initial, submitLabel, pending, error, cancel, onSave }: { initial?: AutomationRule; submitLabel: string; pending: boolean; error: string | null; cancel: LinkProps; onSave: (d: RuleDraft) => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [field, setField] = useState<string>(initial ? initial.condition.field : 'lead_status')
  const [operator, setOperator] = useState<string>(initial ? initial.condition.operator : 'equals')
  const [condValue, setCondValue] = useState<string>(initial ? initial.condition.value : LEAD_STAGES[0])
  const [kind, setKind] = useState<string>(initial ? initial.action.kind : 'create_task')
  const [actionValue, setActionValue] = useState<string>(initial ? initial.action.value : '')
  const [submitted, setSubmitted] = useState(false)

  const nameError = submitted && !name.trim() ? tr('Rule name is required.') : null
  const operatorError = submitted && field === 'lead_status' && (operator === 'greater_than' || operator === 'less_than') ? tr('Lead status supports only "is" and "is not".') : null
  const condError = !submitted ? null : !condValue.trim() ? tr('A condition value is required.') : field === 'qualification_score' && !(/^\d+$/.test(condValue.trim()) && Number(condValue.trim()) <= 100) ? tr('Enter a whole number from 0 to 100.') : null
  const actionError = submitted && !actionValue.trim() ? tr('An action value is required.') : null

  const submit = () => {
    setSubmitted(true)
    const bad = !name.trim() || (field === 'lead_status' && (operator === 'greater_than' || operator === 'less_than')) || !condValue.trim() || (field === 'qualification_score' && !(/^\d+$/.test(condValue.trim()) && Number(condValue.trim()) <= 100)) || !actionValue.trim()
    if (bad) return
    onSave({ name, condition: { field: field as RuleDraft['condition']['field'], operator: operator as RuleDraft['condition']['operator'], value: condValue }, action: { kind: kind as RuleDraft['action']['kind'], value: actionValue } })
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Rule name')} id="rule-name" error={nameError}>
          <Input id="rule-name" data-testid="rule-name" placeholder={tr('Qualify high-scoring leads')} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </FieldGroup>
      <fieldset className="ui-fieldset">
        <legend className="ui-field-legend">{tr('When')}</legend>
        <div className="ui-field-group">
          <Field label={tr('Field')} id="rule-field">
            <Select id="rule-field" data-testid="rule-field" value={field} options={FIELDS.map(([v, l]) => ({ value: v, label: tr(l) }))} onChange={(e) => (setCondValue(defaultValue(e.target.value === 'lead_status')), setField(e.target.value))} />
          </Field>
          <Field label={tr('Operator')} id="rule-operator" error={operatorError}>
            <Select id="rule-operator" data-testid="rule-operator" value={operator} options={OPERATORS.map(([v, l]) => ({ value: v, label: tr(l) }))} onChange={(e) => setOperator(e.target.value)} />
          </Field>
          <Field label={tr('Value')} id="rule-value" error={condError}>
            {field === 'lead_status' ? (
              <Select id="rule-value" data-testid="rule-value" value={condValue} options={stageOptions()} onChange={(e) => setCondValue(e.target.value)} />
            ) : (
              <Input id="rule-value" data-testid="rule-value" type="number" min={0} max={100} step={1} placeholder={tr('80')} value={condValue} onChange={(e) => setCondValue(e.target.value)} />
            )}
          </Field>
        </div>
      </fieldset>
      <fieldset className="ui-fieldset">
        <legend className="ui-field-legend">{tr('Then')}</legend>
        <div className="ui-field-group">
          <Field label={tr('Action')} id="rule-action">
            <Select id="rule-action" data-testid="rule-action" value={kind} options={ACTIONS.map(([v, l]) => ({ value: v, label: tr(l) }))} onChange={(e) => (setActionValue(defaultValue(e.target.value === 'set_lead_status')), setKind(e.target.value))} />
          </Field>
          <Field label={tr('Action value')} id="rule-action-value" error={actionError}>
            {kind === 'set_lead_status' ? (
              <Select id="rule-action-value" data-testid="rule-action-value" value={actionValue} options={stageOptions()} onChange={(e) => setActionValue(e.target.value)} />
            ) : (
              <Input id="rule-action-value" data-testid="rule-action-value" placeholder={tr('Owner name or task title')} value={actionValue} onChange={(e) => setActionValue(e.target.value)} />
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
