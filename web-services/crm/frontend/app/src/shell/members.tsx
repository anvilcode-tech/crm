/**
 * The people of the workspace, three tabs: Members (`/app/members`: who is in the workspace, their role, position and teams), Teams (`/app/members/teams`:
 * the teams, their lead and members) and Positions (`/app/members/positions`: the workspace's own list of jobs). Owners and admins change them
 * (`core.members.manage`, `core.teams.manage`); everybody sees them.
 */
import { api, Button, Card, Empty, ErrorText, Field, formatDate, Input, Link, Page, Select, Table, tr, useCan, useMutation, useQuery, useQueryClient, useShell } from '@anvilcrm/web-sdk'
import { type FormEvent, useState } from 'react'

interface Member {
  user_id: string
  email: string
  name: string
  role: string
  joined_at: string
  position_id: string | null
  position: string | null
  teams: string[]
}

interface Position {
  id: string
  name: string
  sort: number
  members: number
}

interface TeamMember {
  user_id: string
  name: string
  email: string
  position_id: string | null
  position: string | null
}

interface Team {
  id: string
  name: string
  description: string
  lead_id: string | null
  lead: string | null
  created_at: string
  members: TeamMember[]
}

function useMembers() {
  const ws = useShell().workspace.id
  return useQuery({ queryKey: ['members', ws], queryFn: () => api<Member[]>('/workspace/members') })
}

function usePositions() {
  const ws = useShell().workspace.id
  return useQuery({ queryKey: ['members', 'positions', ws], queryFn: () => api<Position[]>('/workspace/positions') })
}

function useTeams() {
  const ws = useShell().workspace.id
  return useQuery({ queryKey: ['members', 'teams', ws], queryFn: () => api<Team[]>('/workspace/teams') })
}

/** Everything on these pages is under the key `members`: one change refreshes the three tabs. */
function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['members'] })
}

function Tabs({ active }: { active: 'members' | 'teams' | 'positions' }) {
  const tabs = [
    { id: 'members', to: '/app/members', label: 'Members' },
    { id: 'teams', to: '/app/members/teams', label: 'Teams' },
    { id: 'positions', to: '/app/members/positions', label: 'Positions' },
  ] as const
  return (
    <div className="ui-tabs-list ac-tabs" role="tablist" data-testid="members-tabs">
      {tabs.map((t) => (
        <Link key={t.id} to={t.to} role="tab" aria-selected={active === t.id} className="ui-tabs-trigger" data-testid={`tab-${t.id}`}>
          {tr(t.label)}
        </Link>
      ))}
    </div>
  )
}

/** The position of a member: a select for those who may change it, the name for everybody else. */
function PositionSelect({ userId, positionId, positionName }: { userId: string; positionId: string | null; positionName: string | null }) {
  const can = useCan('core.teams.manage')
  const positions = usePositions()
  const refresh = useRefresh()
  const set = useMutation({ mutationFn: (id: string) => api(`/workspace/members/${userId}/position`, { method: 'PUT', body: { position_id: id || null } }), onSuccess: refresh })
  if (!can) return <span>{positionName ?? '—'}</span>
  return (
    <Select value={positionId ?? ''} onChange={(e) => set.mutate(e.target.value)} aria-label={tr('Position')} className="ac-position" data-testid="member-position">
      <option value="">{tr('No position')}</option>
      {(positions.data ?? []).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </Select>
  )
}

// --- Members -----------------------------------------------------------------------------------------------------------------------------------------------

export function Members() {
  const shell = useShell()
  const refresh = useRefresh()
  const canManage = useCan('core.members.manage')
  const list = useMembers()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('member')
  const add = useMutation({
    mutationFn: () => api('/workspace/members', { body: { email, role } }),
    onSuccess: () => {
      setEmail('')
      void refresh()
    },
  })
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }
  return (
    <Page title={tr('Members')} description={tr('The people of the workspace: their role, position and teams.')}>
      <Tabs active="members" />
      {canManage && (
        <Card title={tr('Add a member')}>
          <form className="ac-form ac-form-row" onSubmit={onSubmit}>
            <Field label={tr('Email of an account')}>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Field label={tr('Role')}>
              <Select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="member">{tr('member')}</option>
                <option value="admin">{tr('admin')}</option>
                {shell.workspace.role === 'owner' && <option value="owner">{tr('owner')}</option>}
              </Select>
            </Field>
            <Button type="submit" disabled={add.isPending}>
              {tr('Add')}
            </Button>
          </form>
          <ErrorText error={add.error} />
        </Card>
      )}
      <ErrorText error={list.error} />
      <div className="ac-scroll" data-testid="members-list">
        <Table
          rows={list.data ?? []}
          rowKey={(m) => m.user_id}
          columns={[
            { header: tr('Name'), cell: (m) => m.name },
            { header: tr('Email'), cell: (m) => m.email },
            { header: tr('Role'), cell: (m) => tr(m.role) },
            { header: tr('Position'), cell: (m) => <PositionSelect userId={m.user_id} positionId={m.position_id} positionName={m.position} /> },
            { header: tr('Teams'), cell: (m) => (m.teams.length ? m.teams.join(', ') : <span className="ac-muted">—</span>) },
            { header: tr('Joined'), cell: (m) => formatDate(m.joined_at) },
          ]}
        />
      </div>
    </Page>
  )
}

// --- Teams -------------------------------------------------------------------------------------------------------------------------------------------------

export function Teams() {
  const can = useCan('core.teams.manage')
  const teams = useTeams()
  const [adding, setAdding] = useState(false)
  return (
    <Page
      title={tr('Teams')}
      description={tr('Groups of members that work together, each with a lead. A member may be in several teams.')}
      actions={
        can &&
        !adding && (
          <Button onClick={() => setAdding(true)} data-testid="team-new">
            {tr('New team')}
          </Button>
        )
      }
    >
      <Tabs active="teams" />
      {adding && <TeamForm onDone={() => setAdding(false)} />}
      <ErrorText error={teams.error} />
      {teams.isSuccess && teams.data.length === 0 && <Empty>{tr('No teams yet.')}</Empty>}
      <div className="ac-grid" data-testid="teams">
        {(teams.data ?? []).map((t) => (
          <TeamCard key={t.id} team={t} />
        ))}
      </div>
    </Page>
  )
}

function TeamForm({ team, onDone }: { team?: Team; onDone: () => void }) {
  const refresh = useRefresh()
  const members = useMembers()
  const [f, setF] = useState({ name: team?.name ?? '', description: team?.description ?? '', lead_id: team?.lead_id ?? '' })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, lead_id: f.lead_id || null }
      return team ? api(`/workspace/teams/${team.id}`, { method: 'PUT', body }) : api('/workspace/teams', { body })
    },
    onSuccess: () => (refresh(), onDone()),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <Card title={team ? tr('Edit the team') : tr('New team')}>
      <form className="ac-form" onSubmit={submit} data-testid="team-form">
        <div className="ac-form ac-form-row">
          <Field label={tr('Name')}>
            <Input value={f.name} onChange={set('name')} required maxLength={80} data-testid="team-name" />
          </Field>
          <Field label={tr('Lead')}>
            <Select value={f.lead_id} onChange={set('lead_id')} data-testid="team-lead">
              <option value="">{tr('Nobody')}</option>
              {(members.data ?? []).map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={tr('Description')}>
          <Input value={f.description} onChange={set('description')} maxLength={500} />
        </Field>
        <ErrorText error={save.error} />
        <div className="ac-team-actions">
          <Button type="submit" disabled={save.isPending} data-testid="team-save">
            {tr('Save')}
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            {tr('Cancel')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function TeamCard({ team }: { team: Team }) {
  const can = useCan('core.teams.manage')
  const refresh = useRefresh()
  const members = useMembers()
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState('')
  const act = useMutation({
    mutationFn: ({ path, method }: { path: string; method: 'PUT' | 'DELETE' }) => api(`/workspace/teams/${team.id}${path}`, { method }),
    onSuccess: () => (refresh(), setAdding('')),
  })
  if (editing) return <TeamForm team={team} onDone={() => setEditing(false)} />
  const inTeam = new Set(team.members.map((m) => m.user_id))
  const others = (members.data ?? []).filter((m) => !inTeam.has(m.user_id))
  return (
    <section className="ui-card ac-team" data-testid="team" data-team={team.name}>
      <header className="ac-team-head">
        <div>
          <h3>{team.name}</h3>
          {team.description && <p className="ac-muted">{team.description}</p>}
        </div>
        <span className="ac-muted">{tr('Members: {n}', { n: team.members.length })}</span>
      </header>
      <ul className="ac-list">
        {team.members.map((m) => (
          <li key={m.user_id} className="ac-team-member" data-testid="team-member">
            <span>
              <b>{m.name}</b>
              {m.user_id === team.lead_id && <span className="ui-badge ui-badge-secondary ac-lead">{tr('Lead')}</span>}
            </span>
            <PositionSelect userId={m.user_id} positionId={m.position_id} positionName={m.position} />
            {can && (
              <Button variant="ghost" onClick={() => act.mutate({ path: `/members/${m.user_id}`, method: 'DELETE' })} aria-label={tr('Take out of the team')} data-testid="team-member-remove">
                ×
              </Button>
            )}
          </li>
        ))}
      </ul>
      {can && (
        <div className="ac-team-actions">
          <Select value={adding} onChange={(e) => setAdding(e.target.value)} aria-label={tr('Add to the team')} data-testid="team-add-member">
            <option value="">{tr('Add a member to the team')}</option>
            {others.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.position ? `${m.name} · ${m.position}` : m.name}
              </option>
            ))}
          </Select>
          <Button variant="outline" disabled={!adding || act.isPending} onClick={() => act.mutate({ path: `/members/${adding}`, method: 'PUT' })} data-testid="team-add">
            {tr('Add')}
          </Button>
          <Button variant="ghost" onClick={() => setEditing(true)} data-testid="team-edit">
            {tr('Edit')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => window.confirm(tr('Delete the team {name}? Its members stay in the workspace.', { name: team.name })) && act.mutate({ path: '', method: 'DELETE' })}
            data-testid="team-delete"
          >
            {tr('Delete')}
          </Button>
        </div>
      )}
      <ErrorText error={act.error} />
    </section>
  )
}

// --- Positions ---------------------------------------------------------------------------------------------------------------------------------------------

export function Positions() {
  const can = useCan('core.teams.manage')
  const refresh = useRefresh()
  const positions = usePositions()
  const [name, setName] = useState('')
  const add = useMutation({ mutationFn: () => api('/workspace/positions', { body: { name } }), onSuccess: () => (refresh(), setName('')) })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }
  return (
    <Page title={tr('Positions')} description={tr('The jobs of this workspace: designer, QA engineer, cashier. Each member has one.')}>
      <Tabs active="positions" />
      {can && (
        <Card>
          <form className="ac-form ac-form-row" onSubmit={submit} data-testid="position-form">
            <Field label={tr('New position')}>
              <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} data-testid="position-name" />
            </Field>
            <Button type="submit" disabled={add.isPending} data-testid="position-add">
              {tr('Add')}
            </Button>
          </form>
          <ErrorText error={add.error} />
        </Card>
      )}
      <ErrorText error={positions.error} />
      {positions.isSuccess && positions.data.length === 0 ? (
        <Empty>{tr('No positions yet.')}</Empty>
      ) : (
        <div className="ac-scroll" data-testid="positions">
          <Table
            rows={positions.data ?? []}
            rowKey={(p) => p.id}
            columns={[
              { header: tr('Position'), cell: (p) => <PositionName position={p} /> },
              { header: tr('Members'), align: 'right', cell: (p) => p.members },
              { header: '', align: 'right', cell: (p) => <PositionActions position={p} /> },
            ]}
          />
        </div>
      )}
    </Page>
  )
}

function PositionName({ position }: { position: Position }) {
  const can = useCan('core.teams.manage')
  const refresh = useRefresh()
  const [name, setName] = useState(position.name)
  const save = useMutation({ mutationFn: () => api(`/workspace/positions/${position.id}`, { method: 'PUT', body: { name } }), onSuccess: refresh })
  if (!can) return <span>{position.name}</span>
  return (
    <span className="ac-position-name">
      <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== position.name && save.mutate()} maxLength={80} aria-label={tr('Position')} data-testid="position-rename" />
      <ErrorText error={save.error} />
    </span>
  )
}

function PositionActions({ position }: { position: Position }) {
  const can = useCan('core.teams.manage')
  const refresh = useRefresh()
  const remove = useMutation({ mutationFn: () => api(`/workspace/positions/${position.id}`, { method: 'DELETE' }), onSuccess: refresh })
  if (!can) return null
  return (
    <Button
      variant="ghost"
      onClick={() => window.confirm(tr('Delete the position {name}? Its members keep their place, without a position.', { name: position.name })) && remove.mutate()}
      data-testid="position-delete"
    >
      {tr('Delete')}
    </Button>
  )
}
