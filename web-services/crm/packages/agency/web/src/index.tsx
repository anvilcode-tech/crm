/**
 * @anvilcrm/agency: the UI half of the agency package (a web development studio in one workspace). Its own sidebar section "Agency":
 * Overview (`/app/agency`: the director's tiles, the late projects, the projects by stage and per team) and Projects (`/app/agency/projects`, one page per
 * project with its team and its stages; every stage card carries the tabs other modules give an `agency.stage`, the tasks of that stage first of all).
 * Settings > Project stages (`/app/settings/project-stages`) is the workspace's stage template. Elsewhere: a Projects tab on a company of the core and a
 * "Start a project" button on a won deal. A dashboard widget lists the late projects. It imports nothing but `@anvilcrm/web-sdk`.
 */
import {
  api,
  Button,
  buttonClass,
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
  useExtensions,
  useMutation,
  useNavigate,
  useParams,
  useQuery,
  useQueryClient,
  useRecord,
  useShell,
} from '@anvilcrm/web-sdk'
import { type FormEvent, useEffect, useRef, useState } from 'react'

import { ru } from './ru.ts'

// --- the data -----------------------------------------------------------------------------------------------------------------------------------------------

const KINDS = ['site', 'web_app', 'mobile_app'] as const
const KIND_LABEL: Record<string, string> = { site: 'Site', web_app: 'Web app', mobile_app: 'Mobile app' }

interface Project {
  id: string
  name: string
  kind: string
  company_id: string | null
  company: string | null
  manager_id: string | null
  manager: string | null
  team_id: string | null
  team: string | null
  deal_id: string | null
  budget_minor: number
  starts_on: string
  due_on: string
  /** the name of the current stage, `done` when all are */
  stage: string
  stage_due_on: string | null
  stages_done: number
  stages_total: number
  late: boolean
  days_late: number
}

interface StageRow {
  id: string
  name: string
  position: number
  owner_position_id: string | null
  owner_position: string | null
  owner_id: string | null
  owner: string | null
  owner_chosen: boolean
  optional: boolean
  starts_on: string
  due_on: string
  done_at: string | null
  current: boolean
  late: boolean
}

interface TeamMember {
  id: string
  name: string
  position: string | null
}

interface TemplateStage {
  id: string
  name: string
  position: number
  owner_position_id: string | null
  owner_position: string | null
  weight: number
  optional: boolean
}

interface Person {
  id: string
  name: string
  email: string
  role: string
  position: string | null
}

interface Team {
  id: string
  name: string
}

interface Position {
  id: string
  name: string
}

interface Overview {
  tiles: { projects_in_work: number; projects_late: number; projects_total: number; budget_in_work_minor: number; clients: number }
  projects_by_stage: { stage: string; count: number }[]
  teams: { team_id: string | null; team: string | null; projects: number; late: number }[]
}

/** The part of a deal (of the deals module, over HTTP: no import) that starts a project. */
interface DealLite {
  id: string
  title: string
  company_id: string | null
  status: string
  value_minor: number
}

const money = (minor: number) => formatNumber(Math.round(minor / 100))
const today = () => new Date().toISOString().slice(0, 10)
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10)
/** A stage name of the template: the default names have translations, the workspace's own are shown as they are. */
const stageLabel = (name: string) => (name === 'done' ? tr('Finished') : tr(name))

function useWs() {
  return useShell().workspace.id
}

function usePeople() {
  const ws = useWs()
  return useQuery({ queryKey: ['agency', 'people', ws], queryFn: () => api<Person[]>('/agency/people') })
}

function useTeams() {
  const ws = useWs()
  return useQuery({ queryKey: ['agency', 'teams', ws], queryFn: () => api<Team[]>('/workspace/teams') })
}

function useTemplate() {
  const ws = useWs()
  return useQuery({ queryKey: ['agency', 'template', ws], queryFn: () => api<TemplateStage[]>('/agency/template') })
}

function useProjects(query: Record<string, string | boolean | undefined> = {}) {
  const ws = useWs()
  return useQuery({ queryKey: ['agency', 'projects', ws, query], queryFn: () => api<Project[]>('/agency/projects', { query }) })
}

function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['agency'] })
}

// --- small blocks ---------------------------------------------------------------------------------------------------------------------------------------

/** One cell per stage: done, the current one (red when late), still to come. */
function StageSteps({ project }: { project: Project }) {
  return (
    <span className="ag-steps" title={stageLabel(project.stage)} data-testid="stage-steps" data-done={project.stages_done}>
      {Array.from({ length: project.stages_total }, (_, i) => (
        <span key={i} data-state={i < project.stages_done ? 'done' : i === project.stages_done ? (project.late ? 'late' : 'current') : 'todo'} />
      ))}
    </span>
  )
}

function StageBadge({ project }: { project: Project }) {
  return (
    <span className="ag-stage">
      <StageSteps project={project} />
      <span>{stageLabel(project.stage)}</span>
    </span>
  )
}

function LateBadge({ project }: { project: Project }) {
  if (!project.late) return null
  return (
    <span className="ui-badge ui-badge-destructive" data-testid="late">
      {tr('{days} d late', { days: project.days_late })}
    </span>
  )
}

function ProjectLink({ project }: { project: Project }) {
  return (
    <Link to="/app/agency/projects/$id" params={{ id: project.id }} className="ag-link">
      {project.name}
    </Link>
  )
}

function ProjectsTable({ rows, showCompany = true }: { rows: Project[]; showCompany?: boolean }) {
  return (
    <Table
      rows={rows}
      rowKey={(p) => p.id}
      columns={[
        { header: tr('Project'), cell: (p) => <ProjectLink project={p} /> },
        ...(showCompany
          ? [{ header: tr('Client'), cell: (p: Project) => (p.company_id ? <RecordLink kind="contacts.company" id={p.company_id} showKind={false} className="ag-link-muted" /> : '—') }]
          : []),
        { header: tr('Team'), cell: (p) => p.team ?? '—' },
        { header: tr('Manager'), cell: (p) => p.manager ?? '—' },
        { header: tr('Stage'), cell: (p) => <StageBadge project={p} /> },
        { header: tr('Deadline'), cell: (p) => formatDate(p.due_on) },
        { header: '', align: 'right', cell: (p) => <LateBadge project={p} /> },
      ]}
    />
  )
}

function Bars({ rows }: { rows: { label: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <div className="ac-bars">
      {rows.map((r) => (
        <div key={r.label} className="ac-bar">
          <span>{r.label}</span>
          <span className="ac-bar-fill" style={{ width: `${(r.count / max) * 100}%` }} />
          <b>{r.count}</b>
        </div>
      ))}
    </div>
  )
}

// --- Overview ----------------------------------------------------------------------------------------------------------------------------------------------

function OverviewPage() {
  const ws = useWs()
  const overview = useQuery({ queryKey: ['agency', 'overview', ws], queryFn: () => api<Overview>('/agency/overview') })
  const late = useProjects({ late: true })
  const o = overview.data
  return (
    <Page
      title={tr('Agency overview')}
      description={tr('Every project of the studio, the late ones first, by stage and by team.')}
      actions={
        <Link to="/app/agency/projects" className={buttonClass('outline')}>
          {tr('All projects')}
        </Link>
      }
    >
      <ErrorText error={overview.error ?? late.error} />
      {o && (
        <StatGrid>
          <Stat label={tr('Projects in work')} value={o.tiles.projects_in_work} hint={tr('In all: {n}', { n: o.tiles.projects_total })} />
          <Stat label={tr('Late projects')} value={<span data-testid="tile-late" className={o.tiles.projects_late ? 'ag-danger' : undefined}>{o.tiles.projects_late}</span>} />
          <Stat label={tr('Budget in work')} value={money(o.tiles.budget_in_work_minor)} />
          <Stat label={tr('Clients')} value={o.tiles.clients} />
        </StatGrid>
      )}
      <Card title={tr('Late projects')} actions={<Link to="/app/agency/projects">{tr('All projects')}</Link>}>
        {late.isSuccess && late.data.length === 0 ? <p className="ac-muted">{tr('Nothing is late.')}</p> : <ProjectsTable rows={late.data ?? []} />}
      </Card>
      {o && (
        <div className="ac-grid">
          <Card title={tr('Projects by stage')}>
            <Bars rows={o.projects_by_stage.map((s) => ({ label: stageLabel(s.stage), count: s.count }))} />
          </Card>
          <Card title={tr('Teams')}>
            <ul className="ac-list" data-testid="team-load">
              {o.teams.map((t) => (
                <li key={t.team_id ?? 'none'}>
                  <span>{t.team ?? tr('No team')}</span>
                  <span className="ac-muted">
                    {tr('In work: {n}', { n: t.projects })}
                    {t.late > 0 && (
                      <>
                        {' · '}
                        <span className="ag-danger">{tr('Late: {n}', { n: t.late })}</span>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </Page>
  )
}

// --- Projects --------------------------------------------------------------------------------------------------------------------------------------------

function ProjectsPage() {
  const canManage = useCan('agency.manage')
  const [company, setCompany] = useState<RecordRefValue | null>(null)
  const [team, setTeam] = useState('')
  const [manager, setManager] = useState('')
  const [stage, setStage] = useState('')
  const [lateOnly, setLateOnly] = useState(false)
  const projects = useProjects({ company: company?.id, team: team || undefined, manager: manager || undefined, stage: stage || undefined, late: lateOnly || undefined })
  const people = usePeople()
  const teams = useTeams()
  const template = useTemplate()
  const rows = projects.data ?? []
  return (
    <Page
      title={tr('Projects')}
      description={tr('The projects of every client: late ones first, then by due date.')}
      actions={
        canManage && (
          <Link to="/app/agency/projects/new" className={buttonClass()} data-testid="project-new">
            {tr('New project')}
          </Link>
        )
      }
    >
      <div className="ag-filters" data-testid="project-filters">
        <RecordPicker value={company} onChange={setCompany} kinds={['contacts.company']} placeholder={tr('All clients')} testid="filter-company" />
        <Select value={team} onChange={(e) => setTeam(e.target.value)} aria-label={tr('Team')}>
          <option value="">{tr('All teams')}</option>
          {teams.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        <Select value={manager} onChange={(e) => setManager(e.target.value)} aria-label={tr('Manager')}>
          <option value="">{tr('All managers')}</option>
          {people.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Select value={stage} onChange={(e) => setStage(e.target.value)} aria-label={tr('Stage')}>
          <option value="">{tr('All stages')}</option>
          {[...(template.data ?? []).map((t) => t.name), 'done'].map((s) => (
            <option key={s} value={s}>
              {stageLabel(s)}
            </option>
          ))}
        </Select>
        <label className="ui-checkbox-label ag-check">
          <input type="checkbox" checked={lateOnly} onChange={(e) => setLateOnly(e.target.checked)} data-testid="late-only" />
          {tr('Late only')}
        </label>
        <span className="ac-muted">{tr('Projects: {n}', { n: rows.length })}</span>
      </div>
      <ErrorText error={projects.error} />
      {projects.isSuccess && rows.length === 0 ? <Empty>{tr('No projects match.')}</Empty> : <ProjectsTable rows={rows} />}
    </Page>
  )
}

/** A new project: of a company, with a team; from a won deal (`?deal=`) the company, the name and the budget come prefilled. */
function NewProjectPage() {
  const params = new URLSearchParams(window.location.search)
  const dealId = params.get('deal')
  const ws = useWs()
  const deal = useQuery({ queryKey: ['agency', 'deal', ws, dealId], queryFn: () => api<DealLite>(`/deals/${dealId}`), enabled: Boolean(dealId), retry: false })
  if (dealId && deal.isPending) return <Page title={tr('New project')}>{null}</Page>
  return <ProjectForm deal={deal.data ?? null} companyId={params.get('company')} />
}

function ProjectForm({ deal, companyId }: { deal: DealLite | null; companyId: string | null }) {
  const people = usePeople()
  const teams = useTeams()
  const template = useTemplate()
  const navigate = useNavigate()
  const refresh = useRefresh()
  const startCompany = deal?.company_id ?? companyId
  const [company, setCompany] = useState<RecordRefValue | null>(startCompany ? { kind: 'contacts.company', id: startCompany } : null)
  const [name, setName] = useState(deal?.title ?? '')
  const [kind, setKind] = useState<string>('site')
  const [manager, setManager] = useState('')
  const [team, setTeam] = useState('')
  const [budget, setBudget] = useState(deal ? String(Math.round(deal.value_minor / 100)) : '')
  const [startsOn, setStartsOn] = useState(today())
  const [dueOn, setDueOn] = useState(addDays(today(), 90))
  const create = useMutation({
    mutationFn: () =>
      api<{ id: string }>('/agency/projects', {
        method: 'POST',
        body: {
          company_id: company?.id,
          name,
          kind,
          manager_id: manager || null,
          team_id: team || null,
          budget_minor: Math.round(Number(budget || 0) * 100),
          starts_on: startsOn,
          due_on: dueOn,
          deal_id: deal?.id ?? null,
        },
      }),
    onSuccess: (r) => {
      refresh()
      void navigate({ to: '/app/agency/projects/$id', params: { id: r.id } })
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate()
  }
  return (
    <Page title={tr('New project')} description={deal ? tr('From the deal {title}', { title: deal.title }) : tr('A project of a client, done by a team through the stages of the template.')}>
      <Card>
        <form className="ac-form" onSubmit={submit} data-testid="project-form">
          <Field label={tr('Client')}>
            <RecordPicker value={company} onChange={setCompany} kinds={['contacts.company']} placeholder={tr('Find a company')} testid="project-company" />
          </Field>
          <Field label={tr('Project name')}>
            <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} data-testid="project-name" />
          </Field>
          <div className="ac-row">
            <Field label={tr('Kind')}>
              <Select value={kind} onChange={(e) => setKind(e.target.value)} data-testid="project-kind">
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {tr(KIND_LABEL[k] ?? k)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tr('Budget')}>
              <Input type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} data-testid="project-budget" />
            </Field>
          </div>
          <div className="ac-row">
            <Field label={tr('Team')}>
              <Select value={team} onChange={(e) => setTeam(e.target.value)} data-testid="project-team">
                <option value="">{tr('Not chosen')}</option>
                {teams.data?.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tr('Manager')}>
              <Select value={manager} onChange={(e) => setManager(e.target.value)} data-testid="project-manager">
                <option value="">{tr('Not chosen')}</option>
                {people.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.position ? `${p.name} · ${tr(p.position)}` : p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="ac-row">
            <Field label={tr('Start')}>
              <Input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required data-testid="project-start" />
            </Field>
            <Field label={tr('Deadline')}>
              <Input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} required data-testid="project-due" />
            </Field>
          </div>
          {template.data && (
            <p className="ac-muted" data-testid="project-stages-hint">
              {tr('Stages')}: {template.data.map((t) => stageLabel(t.name)).join(' → ')}
            </p>
          )}
          <ErrorText error={create.error} />
          <div className="ag-actions">
            <Button type="submit" disabled={create.isPending || !company} data-testid="project-create">
              {tr('Create project')}
            </Button>
            <Link to="/app/agency/projects" className={buttonClass('ghost')}>
              {tr('Cancel')}
            </Link>
          </div>
        </form>
      </Card>
    </Page>
  )
}

/** The tabs other modules give a stage (`agency.stage`), drawn in its card: the tasks of the stage first of all. */
function StageTabs({ id }: { id: string }) {
  const tabs = useExtensions('record.tabs', 'agency.stage')
  const [open, setOpen] = useState(0)
  const tab = tabs[open]
  if (!tab) return null
  return (
    <div className="ag-stage-tabs" data-testid="stage-tabs">
      {tabs.length > 1 && (
        <div className="ag-actions">
          {tabs.map((t, i) => (
            <Button key={`${t.module}.${t.id}`} variant={i === open ? 'outline' : 'ghost'} onClick={() => setOpen(i)}>
              {tr(t.label)}
            </Button>
          ))}
        </div>
      )}
      <tab.component kind="agency.stage" id={id} />
    </div>
  )
}

function StageCard({ stage, people, canManage, focus, onChanged }: { stage: StageRow; people: Person[]; canManage: boolean; focus: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(stage.current || focus)
  const done = !!stage.done_at
  const state = done ? 'done' : stage.current ? (stage.late ? 'late' : 'current') : 'todo'
  const update = useMutation({ mutationFn: (body: Record<string, unknown>) => api(`/agency/stages/${stage.id}`, { method: 'PUT', body }), onSuccess: onChanged })
  const ref = useRef<HTMLLIElement>(null)
  // a link to the stage (`?stage=`, the page of an `agency.stage` record) opens the project at it
  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ block: 'start' })
  }, [focus])
  return (
    <li ref={ref} data-stage={stage.name} data-state={state} data-testid="stage" id={`stage-${stage.id}`}>
      <div className="ag-stage-head">
        <span className="ag-dot" />
        <div className="ag-timeline-body">
          <b>
            {stageLabel(stage.name)}
            {stage.optional && <span className="ac-muted"> · {tr('optional')}</span>}
          </b>
          <span className="ac-muted">
            {formatDate(stage.starts_on)} – {formatDate(stage.due_on)}
            {done && stage.done_at ? ` · ${tr('done {date}', { date: formatDate(stage.done_at) })}` : ''}
          </span>
          <span className="ac-muted" data-testid="stage-owner">
            {stage.owner_position ? `${tr(stage.owner_position)}: ` : ''}
            {stage.owner ?? tr('nobody in the team')}
          </span>
        </div>
        <div className="ag-actions">
          {canManage && !done && (
            <Select
              value={stage.owner_chosen ? (stage.owner_id ?? '') : ''}
              onChange={(e) => update.mutate({ set_owner: true, owner_id: e.target.value || null })}
              aria-label={tr('Owner')}
              data-testid="stage-owner-select"
            >
              <option value="">{tr('By position in the team')}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.position ? `${p.name} · ${tr(p.position)}` : p.name}
                </option>
              ))}
            </Select>
          )}
          {canManage && (done || stage.current) && (
            <Button variant={done ? 'ghost' : 'outline'} onClick={() => update.mutate({ done: !done })} disabled={update.isPending} data-testid="stage-toggle">
              {done ? tr('Reopen') : tr('Close the stage')}
            </Button>
          )}
          <Button variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="stage-open">
            {open ? tr('Hide tasks') : tr('Tasks')}
          </Button>
        </div>
      </div>
      <ErrorText error={update.error} />
      {open && <StageTabs id={stage.id} />}
    </li>
  )
}

function ProjectEditForm({ project, onDone }: { project: Project; onDone: () => void }) {
  const people = usePeople()
  const teams = useTeams()
  const refresh = useRefresh()
  const [name, setName] = useState(project.name)
  const [kind, setKind] = useState(project.kind)
  const [manager, setManager] = useState(project.manager_id ?? '')
  const [team, setTeam] = useState(project.team_id ?? '')
  const [budget, setBudget] = useState(String(Math.round(project.budget_minor / 100)))
  const save = useMutation({
    mutationFn: () =>
      api(`/agency/projects/${project.id}`, {
        method: 'PUT',
        body: { name, kind, manager_id: manager || null, team_id: team || null, budget_minor: Math.round(Number(budget || 0) * 100) },
      }),
    onSuccess: () => (refresh(), onDone()),
  })
  return (
    <form
      className="ac-form"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
      data-testid="project-edit"
    >
      <Field label={tr('Project name')}>
        <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      </Field>
      <div className="ac-row">
        <Field label={tr('Kind')}>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {tr(KIND_LABEL[k] ?? k)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={tr('Budget')}>
          <Input type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </Field>
      </div>
      <div className="ac-row">
        <Field label={tr('Team')}>
          <Select value={team} onChange={(e) => setTeam(e.target.value)} data-testid="edit-team">
            <option value="">{tr('Not chosen')}</option>
            {teams.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={tr('Manager')}>
          <Select value={manager} onChange={(e) => setManager(e.target.value)}>
            <option value="">{tr('Not chosen')}</option>
            {people.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <ErrorText error={save.error} />
      <div className="ag-actions">
        <Button type="submit" disabled={save.isPending} data-testid="edit-save">
          {tr('Save')}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          {tr('Cancel')}
        </Button>
      </div>
    </form>
  )
}

function ProjectPage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const focus = new URLSearchParams(window.location.search).get('stage')
  const ws = useWs()
  const refresh = useRefresh()
  const qc = useQueryClient()
  const canManage = useCan('agency.manage')
  const people = usePeople()
  const [editing, setEditing] = useState(false)
  const data = useQuery({ queryKey: ['agency', 'project', ws, id], queryFn: () => api<{ project: Project; stages: StageRow[]; team: TeamMember[] }>(`/agency/projects/${id}`) })
  const changed = () => {
    void refresh()
    // a stage that starts makes a task for its owner
    void qc.invalidateQueries({ queryKey: ['tasks'] })
  }
  const p = data.data?.project
  return (
    <Page
      title={p?.name ?? tr('Project')}
      description={p?.company_id && <RecordLink kind="contacts.company" id={p.company_id} showKind={false} />}
      actions={
        p && (
          <div className="ag-actions">
            <LateBadge project={p} />
            {canManage && !editing && (
              <Button variant="outline" onClick={() => setEditing(true)} data-testid="project-edit-open">
                {tr('Edit')}
              </Button>
            )}
            <RecordActions kind="agency.project" id={p.id} />
          </div>
        )
      }
    >
      <ErrorText error={data.error} />
      {p && (
        <RecordView kind="agency.project" id={p.id}>
          {editing && (
            <Card title={tr('Edit the project')}>
              <ProjectEditForm project={p} onDone={() => setEditing(false)} />
            </Card>
          )}
          <StatGrid>
            <Stat label={tr('Stage')} value={stageLabel(p.stage)} hint={p.stage_due_on ? tr('Due {date}', { date: formatDate(p.stage_due_on) }) : undefined} />
            <Stat label={tr('Team')} value={p.team ?? '—'} hint={p.manager ? tr('Manager: {name}', { name: p.manager }) : undefined} />
            <Stat label={tr('Kind')} value={tr(KIND_LABEL[p.kind] ?? p.kind)} />
            <Stat label={tr('Budget')} value={money(p.budget_minor)} />
            <Stat label={tr('Deadline')} value={formatDate(p.due_on)} hint={tr('Started {date}', { date: formatDate(p.starts_on) })} />
          </StatGrid>
          {p.deal_id && (
            <p className="ac-muted">
              {tr('Won from the deal')} <RecordLink kind="deals.deal" id={p.deal_id} showKind={false} />
            </p>
          )}
          <Card title={tr('Stages')}>
            <ol className="ag-timeline ag-stages" data-testid="stages">
              {data.data?.stages.map((s) => (
                <StageCard key={s.id} stage={s} people={people.data ?? []} canManage={canManage} focus={s.id === focus} onChanged={changed} />
              ))}
            </ol>
          </Card>
          <Card title={tr('Team')} actions={<Link to="/app/members">{tr('Teams and positions')}</Link>}>
            {data.data && data.data.team.length === 0 ? (
              <p className="ac-muted">{p.team_id ? tr('The team has nobody yet.') : tr('No team yet. Choose one in Edit.')}</p>
            ) : (
              <ul className="ac-list" data-testid="project-team">
                {data.data?.team.map((m) => (
                  <li key={m.id}>
                    <span>{m.name}</span>
                    <span className="ac-muted">{m.position ? tr(m.position) : '—'}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </RecordView>
      )}
    </Page>
  )
}

/** The page of an `agency.stage` record: its project, at that stage. */
function StagePage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const navigate = useNavigate()
  const stage = useQuery({ queryKey: ['agency', 'stage', id], queryFn: () => api<{ project_id: string }>(`/agency/stages/${id}`) })
  if (stage.data) void navigate({ to: '/app/agency/projects/$id', params: { id: stage.data.project_id }, search: { stage: id } as never, replace: true })
  return (
    <Page title={tr('Project stage')}>
      <ErrorText error={stage.error} />
    </Page>
  )
}

// --- the stage template ------------------------------------------------------------------------------------------------------------------------------------

interface TemplateRow {
  name: string
  owner_position_id: string
  weight: number
  optional: boolean
}

function TemplateSettings() {
  const template = useTemplate()
  const ws = useWs()
  const positions = useQuery({ queryKey: ['agency', 'positions', ws], queryFn: () => api<Position[]>('/workspace/positions') })
  const refresh = useRefresh()
  const canManage = useCan('agency.manage')
  const [rows, setRows] = useState<TemplateRow[] | null>(null)
  const list: TemplateRow[] =
    rows ?? (template.data ?? []).map((t) => ({ name: t.name, owner_position_id: t.owner_position_id ?? '', weight: t.weight, optional: t.optional }))
  const change = (i: number, patch: Partial<TemplateRow>) => setRows(list.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const swap = (i: number, j: number) => {
    const next = [...list]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    setRows(next)
  }
  const save = useMutation({
    mutationFn: () => api('/agency/template', { method: 'PUT', body: list.map((r) => ({ ...r, name: r.name.trim(), owner_position_id: r.owner_position_id || null })) }),
    onSuccess: () => (setRows(null), refresh()),
  })
  const total = list.reduce((s, r) => s + r.weight, 0) || 1
  return (
    <Page
      title={tr('Project stages')}
      description={tr('The stages every new project goes through, in order. Each is owned by a position: the person of the project team with it. The weight is its share of the time.')}
    >
      <ErrorText error={template.error ?? positions.error} />
      <Card>
        <form
          className="ac-form"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
          data-testid="template-form"
        >
          <ol className="ag-template">
            {list.map((r, i) => (
              <li key={i} data-testid="template-row">
                <Input value={r.name} onChange={(e) => change(i, { name: e.target.value })} required maxLength={60} aria-label={tr('Stage name')} data-testid="template-name" disabled={!canManage} />
                <Select value={r.owner_position_id} onChange={(e) => change(i, { owner_position_id: e.target.value })} aria-label={tr('Owner')} data-testid="template-owner" disabled={!canManage}>
                  <option value="">{tr('No position')}</option>
                  {positions.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {tr(p.name)}
                    </option>
                  ))}
                </Select>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={r.weight}
                  onChange={(e) => change(i, { weight: Number(e.target.value) })}
                  aria-label={tr('Weight')}
                  className="ag-weight"
                  data-testid="template-weight"
                  disabled={!canManage}
                />
                <span className="ac-muted ag-share">{Math.round((r.weight / total) * 100)}%</span>
                <label className="ui-checkbox-label ag-check">
                  <input type="checkbox" checked={r.optional} onChange={(e) => change(i, { optional: e.target.checked })} disabled={!canManage} data-testid="template-optional" />
                  {tr('optional')}
                </label>
                {canManage && (
                  <span className="ag-actions">
                    <Button variant="ghost" onClick={() => swap(i, i - 1)} disabled={i === 0} aria-label={tr('Up')}>
                      ↑
                    </Button>
                    <Button variant="ghost" onClick={() => swap(i, i + 1)} disabled={i === list.length - 1} aria-label={tr('Down')}>
                      ↓
                    </Button>
                    <Button variant="ghost" onClick={() => setRows(list.filter((_, j) => j !== i))} disabled={list.length === 1} data-testid="template-remove">
                      {tr('Remove the stage')}
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ol>
          <p className="ac-muted">{tr('Projects keep the stages they were made with; a change applies to new projects.')}</p>
          <ErrorText error={save.error} />
          {canManage && (
            <div className="ag-actions">
              <Button
                variant="outline"
                onClick={() => setRows([...list, { name: '', owner_position_id: '', weight: 1, optional: false }])}
                disabled={list.length >= 12}
                data-testid="template-add"
              >
                {tr('Add stage')}
              </Button>
              <Button type="submit" disabled={save.isPending || rows === null} data-testid="template-save">
                {tr('Save')}
              </Button>
              {rows !== null && (
                <Button variant="ghost" onClick={() => setRows(null)}>
                  {tr('Cancel')}
                </Button>
              )}
            </div>
          )}
        </form>
      </Card>
    </Page>
  )
}

// --- on records of other modules ---------------------------------------------------------------------------------------------------------------------------

/** The Projects tab of a company of the core. */
function CompanyProjects({ id }: RecordProps) {
  const canManage = useCan('agency.manage')
  const projects = useProjects({ company: id })
  return (
    <div className="ac-form" data-testid="company-projects">
      {canManage && (
        <div className="ag-actions">
          <Link to="/app/agency/projects/new" search={{ company: id } as never} className={buttonClass('outline')} data-testid="company-project-new">
            {tr('New project')}
          </Link>
        </div>
      )}
      <ErrorText error={projects.error} />
      {projects.isSuccess && projects.data.length === 0 ? <Empty>{tr('No projects yet.')}</Empty> : projects.data && <ProjectsTable rows={projects.data} showCompany={false} />}
    </div>
  )
}

/** On a deal: its project, or "Start a project" once it is won. */
function DealProjectAction({ id }: RecordProps) {
  const canManage = useCan('agency.manage')
  const projects = useProjects({ deal: id })
  const deal = useRecord({ kind: 'deals.deal', id })
  const ws = useWs()
  const status = useQuery({ queryKey: ['agency', 'deal', ws, id], queryFn: () => api<DealLite>(`/deals/${id}`), retry: false })
  const project = projects.data?.[0]
  if (project)
    return (
      <Link to="/app/agency/projects/$id" params={{ id: project.id }} className={buttonClass('outline')} data-testid="deal-project">
        {tr('Project: {name}', { name: project.name })}
      </Link>
    )
  if (!canManage || !deal.data || status.data?.status !== 'won') return null
  return (
    <Link to="/app/agency/projects/new" search={{ deal: id } as never} className={buttonClass()} data-testid="deal-start-project">
      {tr('Start a project')}
    </Link>
  )
}

function LateWidget() {
  const late = useProjects({ late: true })
  const rows = (late.data ?? []).slice(0, 5)
  return (
    <Card title={tr('Late projects')} actions={<Link to="/app/agency">{tr('Overview')}</Link>}>
      <ErrorText error={late.error} />
      {late.isSuccess && rows.length === 0 ? (
        <p className="ac-muted">{tr('Nothing is late.')}</p>
      ) : (
        <ul className="ac-list">
          {rows.map((p) => (
            <li key={p.id}>
              <ProjectLink project={p} />
              <LateBadge project={p} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export default defineModule({
  id: 'agency',
  label: 'Agency',
  nav: [
    { to: '/app/agency', label: 'Overview', icon: 'chart', permission: 'agency.read' },
    { to: '/app/agency/projects', label: 'Projects', icon: 'tasks', permission: 'agency.read' },
  ],
  routes: [
    { path: 'agency', component: OverviewPage },
    { path: 'agency/projects', component: ProjectsPage },
    { path: 'agency/projects/new', component: NewProjectPage },
    { path: 'agency/projects/$id', component: ProjectPage },
    { path: 'agency/stages/$id', component: StagePage },
  ],
  extends: [
    { place: 'record.tabs', id: 'projects', kinds: ['contacts.company'], label: 'Projects', component: CompanyProjects, permission: 'agency.read' },
    { place: 'record.actions', id: 'project', kinds: ['deals.deal'], component: DealProjectAction, permission: 'agency.read' },
  ],
  settings: [{ path: 'project-stages', label: 'Project stages', component: TemplateSettings, permission: 'agency.read' }],
  widgets: [{ id: 'late', component: LateWidget, permission: 'agency.read' }],
  translations: { ru },
})
