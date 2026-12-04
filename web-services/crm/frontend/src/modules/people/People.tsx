// The team of a workspace (CRM-10, people): the tabs Members, Departments and Invitations of /app/team, and the page of one member (/app/team/$id). Penpot: file crm,
// page Cabinet, boards Team members, Departments, Person. Everybody sees who holds which position; only the owner and the admins see money (the API sends null to others).
import { Link, useNavigate } from '@tanstack/react-router'
import { Banknote, Building2, ListChecks, Plus, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { INVITE_ROLES, type Department, type MemberDetail, type Team } from '../../../shared/schemas'
import { Badge, Button, Card, CardHeader, DeleteButton, DetailList, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Person, Select, StatCard, StatGrid, orDash } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { fmtDate, fmtMoney, tr, trPlural } from '../../core/i18n'
import { useCurrentWorkspace } from '../../core/workspace'
import { roleLabel } from '../workspaces/Workspaces'

export type TeamTab = 'members' | 'departments' | 'invitations'

/** Money typed in currency units ("2500", "2 500,50") into minor units; null when it is not a number. */
export function toMinor(v: string): number | null {
  const s = v.replace(/\s/g, '').replace(',', '.')
  if (!s) return 0
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null
}
const units = (minor: number | null | undefined) => (minor == null ? '' : String(minor / 100))

function useCurrency() {
  return useCurrentWorkspace().workspace?.currency ?? 'RUB'
}

export function TeamPage({ tab }: { tab: TeamTab }) {
  const team = useCrm<Team>('/team')
  const departments = useCrm<Department[]>('/team/departments')
  if (team.isPending || departments.isPending) return <Loading what="team" />
  if (team.error) return <LoadError error={team.error} />
  if (departments.error) return <LoadError error={departments.error} />
  const t = team.data
  const tabs: [TeamTab, string, number][] = [['members', tr('Members'), t.members.length], ['departments', tr('Departments'), departments.data.length], ['invitations', tr('Invitations'), t.invites.length]]
  return (
    <>
      <PageHeader title={tr('Team')} description={tr('The people of this workspace, their departments, positions and cost. Nobody outside it sees its data.')}>
        {t.can_manage && tab !== 'invitations' && (
          <LinkButton to="/app/team" search={{ tab: 'invitations' }} variant="default" data-testid="team-invite"><UserPlus size={16} />{tr('Invite')}</LinkButton>
        )}
      </PageHeader>
      <nav className="crm-tabs" aria-label={tr('Team')} data-testid="team-tabs">
        {tabs.map(([key, label, n]) => (
          <Link key={key} to="/app/team" search={{ tab: key }} className="crm-tab" data-active={tab === key} aria-current={tab === key ? 'page' : undefined} data-testid={`team-tab-${key}`}>
            {label} <Badge tone={tab === key ? 'warning' : 'secondary'}>{n}</Badge>
          </Link>
        ))}
      </nav>
      {tab === 'members' && <MembersTab team={t} departments={departments.data} />}
      {tab === 'departments' && <DepartmentsTab canManage={t.can_manage} departments={departments.data} />}
      {tab === 'invitations' && <InvitationsTab team={t} />}
    </>
  )
}

function MembersTab({ team, departments }: { team: Team; departments: Department[] }) {
  const currency = useCurrency()
  const [q, setQ] = useState('')
  const [dep, setDep] = useState('')
  const money = team.can_manage
  const payroll = team.members.reduce((a, m) => a + (m.salary_minor ?? 0), 0)
  const shown = team.members.filter((m) => (!dep || (dep === '-' ? !m.department_id : m.department_id === dep)) && `${m.name} ${m.email} ${m.position ?? ''} ${m.department ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <StatGrid>
        <StatCard testid="stat-people" label={tr('People')} value={team.members.length} icon={<Users size={18} />} />
        <StatCard testid="stat-departments" label={tr('Departments')} value={departments.length} icon={<Building2 size={18} />} tone="info" hint={departments.map((d) => `${d.name} ${d.members}`).join(' · ') || undefined} />
        {money ? (
          <StatCard testid="stat-payroll" label={tr('Monthly payroll')} value={fmtMoney(payroll, currency)} icon={<Banknote size={18} />} tone="orange" hint={tr('Seen by the owner and admins')} />
        ) : (
          <StatCard testid="stat-positions" label={tr('Positions')} value={departments.reduce((a, d) => a + d.positions.length, 0)} icon={<ListChecks size={18} />} tone="orange" />
        )}
      </StatGrid>
      <Card>
        <div className="crm-table-tools">
          <Input type="search" aria-label={tr('Filter people…')} placeholder={tr('Filter people…')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="people-search" />
          <Select aria-label={tr('Department')} value={dep} onChange={(e) => setDep(e.target.value)} data-testid="people-department" options={[{ value: '', label: tr('All departments') }, ...departments.map((d) => ({ value: d.id, label: d.name })), { value: '-', label: tr('No department') }]} />
        </div>
        <table className="ui-table crm-people" aria-label={tr('Members')} data-testid="members">
          <thead className="ui-table-header">
            <tr>
              <th className="ui-table-head">{tr('Name')}</th>
              <th className="ui-table-head">{tr('Department')}</th>
              <th className="ui-table-head">{tr('Position')}</th>
              <th className="ui-table-head">{tr('Role')}</th>
              {money && <th className="ui-table-head ui-cell-number">{tr('Cost / hour')}</th>}
              {money && <th className="ui-table-head ui-cell-number">{tr('Salary / month')}</th>}
            </tr>
          </thead>
          <tbody className="ui-table-body">
            {shown.map((m) => (
              <tr key={m.id} className="ui-table-row" data-testid="member" data-role={m.role} data-id={m.id}>
                <td className="ui-table-cell crm-c-name">
                  <Link to="/app/team/$id" params={{ id: m.id }} className="crm-row-link" data-testid="member-link"><Person name={m.name + (m.me ? ` · ${tr('you')}` : '')} sub={`@${m.handle}`} /></Link>
                </td>
                <td className="ui-table-cell crm-c-dep">{orDash(m.department)}</td>
                <td className="ui-table-cell crm-c-pos" data-testid="member-position">{orDash(m.position)}</td>
                <td className="ui-table-cell crm-c-role"><Badge tone={m.role === 'owner' ? 'warning' : 'secondary'}>{roleLabel(m.role)}</Badge></td>
                {money && <td className="ui-table-cell ui-cell-number crm-c-cost">{m.hour_cost_minor ? fmtMoney(m.hour_cost_minor, currency) : '—'}</td>}
                {money && <td className="ui-table-cell ui-cell-number crm-c-salary" data-testid="member-salary">{m.salary_minor ? fmtMoney(m.salary_minor, currency) : '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="crm-table-foot muted">{trPlural('{n} person', '{n} people', shown.length, { n: shown.length })}</p>
      </Card>
    </>
  )
}

function DepartmentsTab({ canManage, departments }: { canManage: boolean; departments: Department[] }) {
  const currency = useCurrency()
  const [name, setName] = useState('')
  const [pos, setPos] = useState({ department_id: '', name: '', salary: '' })
  const addDepartment = useAct((b: object) => crm<Department>('POST', '/team/departments', b), { ok: (d) => tr('Department {name} added', { name: d.name }), done: () => setName('') })
  const removeDepartment = useAct((id: string) => crm('DELETE', `/team/departments/${id}`), { ok: 'Department deleted' })
  const addPosition = useAct((b: object) => crm('POST', '/team/positions', b), { ok: 'Position added', done: () => setPos((p) => ({ ...p, name: '', salary: '' })) })
  const removePosition = useAct((id: string) => crm('DELETE', `/team/positions/${id}`), { ok: 'Position deleted' })
  const salary = toMinor(pos.salary)
  const depId = pos.department_id || departments[0]?.id || ''
  return (
    <>
      {departments.length === 0 && <EmptyState title={tr('No departments yet')} description={tr('Add the departments of the team, then the positions in each.')} />}
      <div className="crm-departments" data-testid="departments">
        {departments.map((d) => (
          <Card key={d.id} data-testid="department" data-id={d.id}>
            <CardHeader
              title={d.name}
              description={d.payroll_minor == null ? trPlural('{n} person', '{n} people', d.members, { n: d.members }) : `${trPlural('{n} person', '{n} people', d.members, { n: d.members })} · ${tr('{amount} a month', { amount: fmtMoney(d.payroll_minor, currency) })}`}
              action={canManage ? <DeleteButton label={tr('Delete')} confirm={tr('Delete the department {name} and its positions? Its people stay without a position.', { name: d.name })} pending={removeDepartment.pending} onConfirm={() => removeDepartment.run(d.id)} /> : undefined}
            />
            <ul className="crm-positions">
              {d.positions.length === 0 && <li className="muted">{tr('No positions yet')}</li>}
              {d.positions.map((p) => (
                <li key={p.id} data-testid="position" data-id={p.id}>
                  <strong>{p.name}</strong> <Badge tone="secondary">{p.members}</Badge>
                  <span className="crm-positions-end">
                    {p.default_salary_minor != null && <span className="muted">{fmtMoney(p.default_salary_minor, currency)}</span>}
                    {canManage && <DeleteButton label={tr('Delete')} confirm={tr('Delete the position {name}? Its people stay without a position.', { name: p.name })} pending={removePosition.pending} onConfirm={() => removePosition.run(p.id)} />}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      {canManage && (
        <>
          <Card>
            <CardHeader title={tr('Add a department')} description={tr('Management, development, sales: the parts of the team.')} />
            <form className="crm-entry-form" data-testid="department-form" onSubmit={(e) => (e.preventDefault(), addDepartment.run({ name }))}>
              <Field label={tr('Department')} id="department-name"><Input id="department-name" data-testid="department-name" required placeholder={tr('Development')} value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Button type="submit" data-testid="department-submit" loading={addDepartment.pending}><Plus size={16} />{tr('Add')}</Button>
            </form>
            <div style={{ padding: '0 24px 16px' }}><FormError error={addDepartment.error} /></div>
          </Card>
          {departments.length > 0 && (
            <Card>
              <CardHeader title={tr('Add a position')} description={tr('A position belongs to one department; its salary is the default for a new person in it.')} />
              <form className="crm-entry-form" data-testid="position-form" onSubmit={(e) => (e.preventDefault(), salary != null && addPosition.run({ department_id: depId, name: pos.name, default_salary_minor: salary }))}>
                <Field label={tr('Department')} id="position-department"><Select id="position-department" data-testid="position-department" value={depId} onChange={(e) => setPos({ ...pos, department_id: e.target.value })} options={departments.map((d) => ({ value: d.id, label: d.name }))} /></Field>
                <Field label={tr('Position')} id="position-name"><Input id="position-name" data-testid="position-name" required placeholder={tr('QA engineer')} value={pos.name} onChange={(e) => setPos({ ...pos, name: e.target.value })} /></Field>
                <Field label={tr('Default salary')} id="position-salary" error={salary == null ? tr('Enter an amount of money') : null}><Input id="position-salary" data-testid="position-salary" inputMode="decimal" placeholder="0" value={pos.salary} onChange={(e) => setPos({ ...pos, salary: e.target.value })} /></Field>
                <Button type="submit" data-testid="position-submit" loading={addPosition.pending}><Plus size={16} />{tr('Add')}</Button>
              </form>
              <div style={{ padding: '0 24px 16px' }}><FormError error={addPosition.error} /></div>
            </Card>
          )}
        </>
      )}
    </>
  )
}

/** The invitation form and the open invitations (the former part of the team page). */
function InvitationsTab({ team: t }: { team: Team }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<string>('member')
  const invite = useAct((b: object) => crm<{ status: string; email: string }>('POST', '/team/invites', b), {
    ok: (r) => (r.status === 'added' ? tr('{email} joined the workspace', { email: r.email }) : tr('{email} is invited: they join when they sign up', { email: r.email })),
    quiet: true,
    done: () => setEmail(''),
  })
  const cancelInvite = useAct((id: string) => crm('DELETE', `/team/invites/${id}`), { ok: 'Invitation cancelled' })
  return (
    <>
      {t.can_manage && (
        <Card>
          <CardHeader title={tr('Invite a person')} description={tr('A person with an account joins at once; a new address joins when it signs up.')} />
          <form className="crm-entry-form" data-testid="invite-form" onSubmit={(e) => (e.preventDefault(), invite.run({ email, role }))}>
            <Field label={tr('Email')} id="invite-email"><Input id="invite-email" data-testid="invite-email" type="email" required placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label={tr('Role')} id="invite-role"><Select id="invite-role" data-testid="invite-role" value={role} onChange={(e) => setRole(e.target.value)} options={INVITE_ROLES.map((r) => ({ value: r, label: roleLabel(r) }))} /></Field>
            <Button type="submit" data-testid="invite-submit" loading={invite.pending}><UserPlus size={16} />{tr('Invite')}</Button>
          </form>
          <div style={{ padding: '0 24px 16px' }}><FormError error={invite.error} /></div>
        </Card>
      )}
      {t.invites.length === 0 ? (
        <EmptyState title={tr('No invitations')} description={tr('They join when they sign up with this address.')} />
      ) : (
        <Card>
          <CardHeader title={tr('Invitations')} description={tr('They join when they sign up with this address.')} />
          <table className="ui-table" aria-label={tr('Invitations')} data-testid="invites">
            <tbody className="ui-table-body">
              {t.invites.map((i) => (
                <tr key={i.id} className="ui-table-row" data-testid="invite">
                  <td className="ui-table-cell">{i.email}</td>
                  <td className="ui-table-cell"><Badge tone="secondary">{roleLabel(i.role)}</Badge></td>
                  <td className="ui-table-cell">{fmtDate(i.created_at.slice(0, 10))}</td>
                  <td className="ui-table-cell">{t.can_manage && <Button size="sm" variant="outline" data-testid="invite-cancel" disabled={cancelInvite.pending} onClick={() => cancelInvite.run(i.id)}>{tr('Cancel')}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  )
}

/** /app/team/$id: one member, their cost and (for a manager) the form of their department, position, role, salary and hours. */
export function PersonPage({ id }: { id: string }) {
  const m = useCrm<MemberDetail>(`/team/members/${id}`)
  const departments = useCrm<Department[]>('/team/departments')
  const navigate = useNavigate()
  const currency = useCurrency()
  const remove = useAct(() => crm('DELETE', `/team/members/${id}`), { ok: 'Removed from the workspace', done: () => void navigate({ to: '/app/team', search: { tab: 'members' } }) })
  if (m.isPending || departments.isPending) return <Loading what="member" />
  if (m.error) return <LoadError error={m.error} />
  if (departments.error) return <LoadError error={departments.error} />
  const p = m.data
  const where = [p.position, p.department].filter(Boolean).join(' · ')
  return (
    <>
      <PageHeader title={p.name} description={where || tr('No position yet')}>
        <LinkButton to="/app/team" search={{ tab: 'members' }}>{tr('Back')}</LinkButton>
        {p.role !== 'owner' && (p.can_manage || p.me) && <DeleteButton label={p.me ? tr('Leave') : tr('Remove')} confirm={p.me ? tr('Leave this workspace?') : tr('Remove {name} from the workspace?', { name: p.name })} pending={remove.pending} onConfirm={() => remove.run(undefined)} />}
      </PageHeader>
      <StatGrid>
        {p.hour_cost_minor != null && <StatCard testid="stat-hour-cost" label={tr('Cost / hour')} value={fmtMoney(p.hour_cost_minor, currency)} icon={<Banknote size={18} />} tone="orange" hint={tr('Salary / {n} hours', { n: p.hours_per_month })} />}
        {p.salary_minor != null && <StatCard testid="stat-salary" label={tr('Salary / month')} value={fmtMoney(p.salary_minor, currency)} icon={<Banknote size={18} />} tone="success" />}
        <StatCard testid="stat-open-tasks" label={tr('Open tasks')} value={p.open_tasks} icon={<ListChecks size={18} />} tone="info" />
      </StatGrid>
      {p.can_manage ? <PersonForm key={p.id + p.position_id + p.salary_minor + p.hours_per_month + p.role} person={p} departments={departments.data} /> : (
        <Card data-testid="person-detail"><DetailList rows={[[tr('Department'), orDash(p.department)], [tr('Position'), orDash(p.position)], [tr('Role'), roleLabel(p.role)], [tr('Hours a month'), String(p.hours_per_month)]]} /></Card>
      )}
      <Card data-testid="person-contact"><DetailList rows={[[tr('Email'), p.email], [tr('Handle'), `@${p.handle}`], [tr('Joined'), fmtDate(p.joined_at.slice(0, 10))]]} /></Card>
    </>
  )
}

function PersonForm({ person: p, departments }: { person: MemberDetail; departments: Department[] }) {
  const [dep, setDep] = useState(p.department_id ?? '')
  const [position, setPosition] = useState(p.position_id ?? '')
  const [role, setRole] = useState<string>(p.role)
  const [salary, setSalary] = useState(units(p.salary_minor))
  const [hours, setHours] = useState(String(p.hours_per_month))
  const save = useAct((b: object) => crm('PATCH', `/team/members/${p.id}`, b), { ok: 'Saved' })
  const positions = departments.find((d) => d.id === dep)?.positions ?? []
  /** A position chosen for a person without a salary brings its default salary (the same rule as the API). */
  const pickPosition = (id: string) => {
    setPosition(id)
    const def = positions.find((x) => x.id === id)?.default_salary_minor
    if (def && !toMinor(salary)) setSalary(units(def))
  }
  const salaryMinor = toMinor(salary)
  const hoursN = Number(hours)
  const hoursBad = !Number.isInteger(hoursN) || hoursN < 1 || hoursN > 744
  return (
    <Card>
      <div style={{ padding: 24 }}>
        <Form onSubmit={() => !hoursBad && salaryMinor != null && save.run({ position_id: position, salary_minor: salaryMinor, hours_per_month: hoursN, ...(p.role === 'owner' ? {} : { role }) })}>
          <FieldGroup>
            <Field label={tr('Department')} id="person-department"><Select id="person-department" data-testid="person-department" value={dep} onChange={(e) => (setDep(e.target.value), setPosition(''))} options={[{ value: '', label: tr('No department') }, ...departments.map((d) => ({ value: d.id, label: d.name }))]} /></Field>
            <Field label={tr('Position')} id="person-position"><Select id="person-position" data-testid="person-position" value={position} disabled={!dep} onChange={(e) => pickPosition(e.target.value)} options={[{ value: '', label: tr('No position') }, ...positions.map((x) => ({ value: x.id, label: x.name }))]} /></Field>
            {p.role !== 'owner' && (
              <Field label={tr('Role')} id="person-role" description={tr('Owner and admins manage the workspace; members work in it.')}><Select id="person-role" data-testid="person-role" value={role} onChange={(e) => setRole(e.target.value)} options={INVITE_ROLES.map((r) => ({ value: r, label: roleLabel(r) }))} /></Field>
            )}
            <Field label={tr('Salary / month')} id="person-salary" description={tr('Seen only by the owner and admins.')} error={salaryMinor == null ? tr('Enter an amount of money') : null}><Input id="person-salary" data-testid="person-salary" inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} /></Field>
            <Field label={tr('Hours / month')} id="person-hours" description={tr('The cost of an hour is the salary divided by these hours.')} error={hoursBad ? tr('Hours a month must be between 1 and 744') : null}><Input id="person-hours" data-testid="person-hours" type="number" min={1} max={744} value={hours} onChange={(e) => setHours(e.target.value)} /></Field>
          </FieldGroup>
          <FormError error={save.error} />
          <FormActions><Button type="submit" data-testid="person-save" loading={save.pending}>{tr('Save changes')}</Button></FormActions>
        </Form>
      </div>
    </Card>
  )
}
