// The roadmap of a project: its features in groups, with their state on the web and in the phone app, their tests and how far they are released. The cards on top are the
// questions people ask ("what is built but not in production?"): each is a filter with its count. A row opens to what the feature does, what is missing, its tests and tasks.
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronRight, Search } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { FEATURE_RELEASES, FEATURE_STATES, FEATURE_TESTS, type FeatureRelease, type FeatureState, type FeatureTests, type ProjectDetail, type ProjectFeature } from '../../../shared/schemas'
import { Badge, Button, DeleteButton, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Select, Textarea } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr, trPlural } from '../../core/i18n'
import { fmtStamp } from '../wiki/format'
import { toLines } from './Projects'

type Tag = [label: string, tone: 'success' | 'warning' | 'destructive' | 'info' | 'secondary']
const STATE: Record<FeatureState, Tag> = { done: ['Done', 'success'], partial: ['Partly', 'warning'], missing: ['Missing', 'destructive'], na: ['Not needed', 'secondary'] }
const RELEASE: Record<FeatureRelease, Tag> = { production: ['Production', 'success'], staging: ['Staging', 'info'], local: ['Local only', 'warning'], none: ['Not yet', 'secondary'] }
const TESTS: Record<FeatureTests, Tag> = { both: ['e2e and API', 'success'], e2e: ['e2e only', 'warning'], api: ['API only', 'warning'], demo: ['Demo only', 'destructive'], none: ['No test', 'destructive'] }
/** What a feature lacks until its tests are done: both tests exist and none has to run again. */
const TESTS_LACK: Record<FeatureTests, string | null> = { both: null, e2e: 'no API test', api: 'no e2e test', demo: 'demo only', none: 'no tests' }
const testsDone = (f: ProjectFeature) => f.tests === 'both' && !f.rerun
const testsTag = (f: ProjectFeature): Tag => (testsDone(f) ? ['Done', 'success'] : ['Not done', TESTS[f.tests][1] === 'destructive' ? 'destructive' : 'warning'])
const testsNote = (f: ProjectFeature) => [TESTS_LACK[f.tests], f.rerun && 'run again'].filter((x): x is string => !!x).map((x) => tr(x)).join(', ')

const built = (f: ProjectFeature) => f.web_release !== 'none'
const unfinished = (s: FeatureState) => s === 'partial' || s === 'missing'
const VIEWS = {
  all: ['All features', () => true],
  release: ['Built, not in production', (f) => built(f) && f.web_release !== 'production'],
  phone: ['Incomplete in the phone app', (f) => unfinished(f.phone)],
  test: ['Built, tests not done', (f) => built(f) && !testsDone(f)],
  web: ['Not finished on the web', (f) => unfinished(f.web)],
} satisfies Record<string, [string, (f: ProjectFeature) => boolean]>
export type RoadmapView = keyof typeof VIEWS
export const isRoadmapView = (v: unknown): v is RoadmapView => typeof v === 'string' && Object.hasOwn(VIEWS, v)

const TagBadge = ({ tag: [label, tone] }: { tag: Tag }) => <Badge tone={tone}>{tr(label)}</Badge>
const Cell = ({ label, children, note }: { label: string; children: ReactNode; note?: string | false }) => (
  <span className="roadmap-cell">
    <span className="roadmap-cell-label">{label}</span>
    {children}
    {note && <small>{note}</small>}
  </span>
)

const List = ({ title, items, code }: { title: string; items: string[]; code?: boolean }) =>
  items.length === 0 ? null : (
    <>
      <h3>{title}</h3>
      <ul>{items.map((x) => <li key={x}>{code ? <code>{x}</code> : x}</li>)}</ul>
    </>
  )

function Row({ f }: { f: ProjectFeature }) {
  const phoneNote = (f.phone === 'done' || f.phone === 'partial') && f.phone_release !== f.web_release && tr(RELEASE[f.phone_release][0])
  return (
    <details className="roadmap-row" data-testid="feature" data-id={f.id}>
      <summary className="roadmap-cols">
        <span className="roadmap-name"><ChevronRight size={14} aria-hidden="true" />{f.name}</span>
        <Cell label={tr('Web')}><TagBadge tag={STATE[f.web]} /></Cell>
        <Cell label={tr('Phone app')} note={phoneNote}><TagBadge tag={STATE[f.phone]} /></Cell>
        <Cell label={tr('Tests')} note={testsNote(f)}><TagBadge tag={testsTag(f)} /></Cell>
        <Cell label={tr('Released')}><TagBadge tag={RELEASE[f.web_release]} /></Cell>
      </summary>
      <div className="roadmap-more">
        {f.description && <p>{f.description}</p>}
        <List title={tr('What is missing')} items={f.missing} />
        <List title={tr('Tests')} items={f.test_files} code />
        <List title={tr('Tasks')} items={f.tasks} code />
        <LinkButton size="sm" to="/app/projects/$id/feature" params={{ id: f.project_id }} search={{ feature: f.id }} data-testid="edit-feature">{tr('Edit feature')}</LinkButton>
      </div>
    </details>
  )
}

export function ProjectRoadmap({ id, view }: { id: string; view: RoadmapView }) {
  const navigate = useNavigate()
  const remove = useAct(() => crm('DELETE', `/projects/${id}`), { ok: 'Project deleted', done: () => void navigate({ to: '/app/projects' }) })
  const q = useCrm<ProjectDetail>(`/projects/${id}`, undefined, { enabled: !remove.pending }) // not asked again while it is being deleted (it would answer 404)
  const [text, setText] = useState('')
  if (q.isPending) return <Loading what="project" />
  if (q.error) return <LoadError error={q.error} />
  const p = q.data
  const needle = text.trim().toLowerCase()
  const test: (f: ProjectFeature) => boolean = VIEWS[view][1]
  const shown = p.roadmap.filter((f) => test(f) && (!needle || [f.name, f.description, f.group, ...f.missing, ...f.tasks].join(' ').toLowerCase().includes(needle)))
  const groups = [...new Set(p.roadmap.map((f) => f.group))].map((name) => ({ name, features: shown.filter((f) => f.group === name) })).filter((g) => g.features.length)
  return (
    <>
      <PageHeader title={p.name} description={[p.description, p.customer_name, `${tr('Updated')} ${fmtStamp(p.updated_at)}`].filter(Boolean).join(' · ')}>
        {/^https?:\/\//.test(p.website) && <a className="ui-button ui-button-outline ui-button-md" href={p.website} target="_blank" rel="noreferrer" data-testid="project-site">{tr('Open the site')}</a>}
        <LinkButton to="/app/projects/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this project and its roadmap?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
        <LinkButton to="/app/projects/$id/feature" params={{ id }} variant="default" data-testid="new-feature">{tr('New feature')}</LinkButton>
      </PageHeader>
      {p.roadmap.length === 0 ? (
        <EmptyState title={tr('The roadmap is empty')} description={tr('Add the first feature: what it does, where it works and how far it is released.')} />
      ) : (
        <>
          <nav className="roadmap-views" aria-label={tr('Filter features')}>
            {(Object.keys(VIEWS) as RoadmapView[]).map((k) => (
              <Link key={k} to="/app/projects/$id" params={{ id }} search={k === 'all' ? {} : { view: k }} replace resetScroll={false} className="roadmap-view" data-on={k === view || undefined} data-testid={`view-${k}`}>
                <b>{p.roadmap.filter(VIEWS[k][1]).length}</b>
                {tr(VIEWS[k][0])}
              </Link>
            ))}
          </nav>
          <div className="roadmap-bar">
            <div className="ui-data-search">
              <Search size={16} className="ui-icon" />
              <input className="ui-input" type="search" aria-label={tr('Search features…')} placeholder={tr('Search features…')} value={text} onChange={(e) => setText(e.target.value)} data-testid="search-features" />
            </div>
            <span className="muted" aria-live="polite" data-testid="count-features">{trPlural('{n} feature', '{n} features', shown.length)}</span>
          </div>
          <div className="roadmap-table" data-testid="roadmap">
            <div className="roadmap-cols roadmap-head" aria-hidden="true"><span>{tr('Feature')}</span><span>{tr('Web')}</span><span>{tr('Phone app')}</span><span>{tr('Tests')}</span><span>{tr('Released')}</span></div>
            {groups.map((g) => (
              <section key={g.name} data-testid="feature-group">
                <div className="roadmap-group"><h2>{g.name}</h2><span className="muted">{g.features.length}</span></div>
                {g.features.map((f) => <Row key={f.id} f={f} />)}
              </section>
            ))}
            {groups.length === 0 && <p className="roadmap-empty muted" data-testid="no-features">{tr('No feature matches. Clear the search or choose All features.')}</p>}
          </div>
        </>
      )}
      {p.next_steps.length > 0 && (
        <section className="roadmap-notes" data-testid="next-steps">
          <h2>{tr('What to do next')}</h2>
          <ol>{p.next_steps.map((x) => <li key={x}>{x}</li>)}</ol>
        </section>
      )}
      {p.roadmap.length > 0 && (
        <section className="roadmap-notes">
          <h2>{tr('What the tests column means')}</h2>
          <dl>
            <dt><TagBadge tag={['Done', 'success']} /></dt><dd>{tr('The feature has an e2e test and an API test, and neither has to run again.')}</dd>
            <dt><TagBadge tag={['Not done', 'warning']} /></dt><dd>{tr('One of the two is missing or has to run again. A test on demo data does not count.')}</dd>
            <dt><small>{tr('run again')}</small></dt><dd>{tr('The code changed after the last run of the test.')}</dd>
          </dl>
        </section>
      )}
    </>
  )
}

type FeatureDraft = Omit<ProjectFeature, 'id' | 'project_id'>

function FeatureForm({ project, initial, onSave, pending, error, submitLabel }: { project: ProjectDetail; initial?: ProjectFeature; onSave: (d: FeatureDraft) => void; pending: boolean; error: string | null; submitLabel: string }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [group, setGroup] = useState(initial?.group ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [web, setWeb] = useState<FeatureState>(initial?.web ?? 'missing')
  const [phone, setPhone] = useState<FeatureState>(initial?.phone ?? 'na')
  const [webRelease, setWebRelease] = useState<FeatureRelease>(initial?.web_release ?? 'none')
  const [phoneRelease, setPhoneRelease] = useState<FeatureRelease>(initial?.phone_release ?? 'none')
  const [tests, setTests] = useState<FeatureTests>(initial?.tests ?? 'none')
  const [rerun, setRerun] = useState(initial?.rerun ?? false)
  const [missing, setMissing] = useState((initial?.missing ?? []).join('\n'))
  const [tasks, setTasks] = useState((initial?.tasks ?? []).join('\n'))
  const [files, setFiles] = useState((initial?.test_files ?? []).join('\n'))
  const [submitted, setSubmitted] = useState(false)
  const pick = <T extends string>(id: string, label: string, value: T, set: (v: T) => void, list: readonly T[], tags: Record<T, Tag>) => (
    <Field label={label} id={id}><Select id={id} data-testid={id} value={value} onChange={(e) => set(e.target.value as T)} options={list.map((v) => ({ value: v, label: tr(tags[v][0]) }))} /></Field>
  )
  const submit = () => {
    setSubmitted(true)
    if (!name.trim() || !group.trim()) return
    onSave({ name, group, description, web, phone, web_release: webRelease, phone_release: phoneRelease, tests, rerun, missing: toLines(missing), tasks: toLines(tasks), test_files: toLines(files) })
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Feature name')} id="feature-name" error={submitted && !name.trim() ? tr('Feature name is required') : null}><Input id="feature-name" data-testid="feature-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tr('Group')} id="feature-group" description={tr('Pick a group of the roadmap or write a new one.')} error={submitted && !group.trim() ? tr('Group is required') : null}>
          <Input id="feature-group" data-testid="feature-group-input" list="feature-groups" value={group} onChange={(e) => setGroup(e.target.value)} />
        </Field>
        <datalist id="feature-groups">{[...new Set(project.roadmap.map((f) => f.group))].map((g) => <option key={g} value={g} />)}</datalist>
        <Field label={tr('Description')} id="feature-description"><Textarea id="feature-description" data-testid="feature-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="roadmap-pairs">
          {pick('feature-web', tr('Web'), web, setWeb, FEATURE_STATES, STATE)}
          {pick('feature-web-release', tr('Released on the web'), webRelease, setWebRelease, FEATURE_RELEASES, RELEASE)}
          {pick('feature-phone', tr('Phone app'), phone, setPhone, FEATURE_STATES, STATE)}
          {pick('feature-phone-release', tr('Released in the phone app'), phoneRelease, setPhoneRelease, FEATURE_RELEASES, RELEASE)}
          {pick('feature-tests', tr('Tests'), tests, setTests, FEATURE_TESTS, TESTS)}
        </div>
        <label className="ui-checkbox"><input type="checkbox" className="ui-checkbox-input" data-testid="feature-rerun" checked={rerun} onChange={(e) => setRerun(e.target.checked)} /><span className="ui-checkbox-label">{tr('The tests have to run again')}</span></label>
        <Field label={tr('What is missing')} id="feature-missing" description={tr('One per line.')}><Textarea id="feature-missing" data-testid="feature-missing" rows={3} value={missing} onChange={(e) => setMissing(e.target.value)} /></Field>
        <Field label={tr('Test files')} id="feature-files" description={tr('One per line.')}><Textarea id="feature-files" data-testid="feature-files" rows={3} value={files} onChange={(e) => setFiles(e.target.value)} /></Field>
        <Field label={tr('Tasks')} id="feature-tasks" description={tr('The numbers of the tasks in your tracker, one per line.')}><Textarea id="feature-tasks" data-testid="feature-tasks" rows={2} value={tasks} onChange={(e) => setTasks(e.target.value)} /></Field>
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <LinkButton to="/app/projects/$id" params={{ id: project.id }} data-testid="cancel">{tr('Cancel')}</LinkButton>
      </FormActions>
    </Form>
  )
}

/** /app/projects/$id/feature: a new feature, or with ?feature=<id> an existing one. */
export function FeaturePage({ id, featureId }: { id: string; featureId?: string }) {
  const navigate = useNavigate()
  const back = () => void navigate({ to: '/app/projects/$id', params: { id } })
  const q = useCrm<ProjectDetail>(`/projects/${id}`)
  const save = useAct((d: FeatureDraft) => (featureId ? crm('PUT', `/projects/${id}/features/${featureId}`, d) : crm('POST', `/projects/${id}/features`, d)), { ok: featureId ? 'Feature updated' : 'Feature added', quiet: true, done: back })
  const remove = useAct(() => crm('DELETE', `/projects/${id}/features/${featureId}`), { ok: 'Feature deleted', done: back })
  const feature = q.data?.roadmap.find((f) => f.id === featureId)
  return (
    <>
      <PageHeader title={featureId ? tr('Edit feature') : tr('New feature')} description={q.data?.name}>
        {feature && <DeleteButton confirm={tr('Delete this feature?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />}
      </PageHeader>
      {q.isPending ? (
        <Loading what="project" />
      ) : q.error ? (
        <LoadError error={q.error} />
      ) : featureId && !feature ? (
        !remove.pending && <LoadError error="Feature not found" />
      ) : (
        <FeatureForm project={q.data} initial={feature} onSave={save.run} pending={save.pending} error={save.error} submitLabel={featureId ? tr('Save changes') : tr('Add feature')} />
      )}
    </>
  )
}
