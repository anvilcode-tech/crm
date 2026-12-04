// Projects: the products the team makes (a site, an app), for a customer or its own. The page of a project is its roadmap (./Roadmap.tsx). Routes: /app/projects, /new, /$id, /$id/edit, /$id/feature.
import { useNavigate } from '@tanstack/react-router'
import { FolderKanban, ListChecks, Rocket } from 'lucide-react'
import { useState } from 'react'
import type { Customer, Project, ProjectDetail } from '../../../shared/schemas'
import { Button, DataTable, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Person, Select, StatCard, StatGrid, Textarea, orDash, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { fmtStamp } from '../wiki/format'

const columns = (): Column<Project>[] => [
  { key: 'name', label: tr('Project'), sort: (p) => p.name.toLowerCase(), render: (p) => <Person name={p.name} sub={p.website.replace(/^https?:\/\//, '')} /> },
  { key: 'customer', label: tr('Customer'), sort: (p) => (p.customer_name ?? '').toLowerCase(), render: (p) => orDash(p.customer_name) },
  { key: 'released', label: tr('In production'), sort: (p) => (p.features ? p.released / p.features : 0), render: (p) => (p.features ? tr('{n} of {total}', { n: p.released, total: p.features }) : orDash('')) },
  { key: 'updated', label: tr('Updated'), sort: (p) => p.updated_at, render: (p) => <span className="muted">{fmtStamp(p.updated_at)}</span> },
]

export function ProjectsList() {
  const q = useCrm<Project[]>('/projects')
  const rows = q.data ?? []
  return (
    <>
      <PageHeader title={tr('Projects')} description={tr('The products your team makes, each with its roadmap.')}>
        <LinkButton to="/app/projects/new" variant="default" data-testid="new-project">{tr('New project')}</LinkButton>
      </PageHeader>
      {q.isPending ? (
        <Loading what="projects" />
      ) : q.error ? (
        <LoadError error={q.error} />
      ) : rows.length === 0 ? (
        <EmptyState title={tr('No projects yet')} description={tr('Add a site or an app your team makes, then list its features.')} />
      ) : (
        <div className="stack">
          <StatGrid>
            <StatCard testid="stat-projects" label={tr('Projects')} value={rows.length} icon={<FolderKanban size={18} />} />
            <StatCard testid="stat-features" label={tr('Features')} value={rows.reduce((n, p) => n + p.features, 0)} icon={<ListChecks size={18} />} tone="info" />
            <StatCard testid="stat-released" label={tr('In production')} value={rows.reduce((n, p) => n + p.released, 0)} icon={<Rocket size={18} />} tone="success" />
          </StatGrid>
          <DataTable id="projects" label={tr('Projects')} columns={columns()} rows={rows} rowId={(p) => p.id} href={(p) => ({ to: '/app/projects/$id', params: { id: p.id } })} searchText={(p) => `${p.name} ${p.website} ${p.customer_name ?? ''}`} placeholder={tr('Filter projects…')} entity="projects" />
        </div>
      )}
    </>
  )
}

/** The lines of a text field as a list. */
export const toLines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean)

interface ProjectDraft {
  name: string
  website: string
  description: string
  customer_id: string | null
  next_steps: string[]
}

function ProjectForm({ initial, onSave, pending, error, submitLabel, cancelTo }: { initial?: Project; onSave: (d: ProjectDraft) => void; pending: boolean; error: string | null; submitLabel: string; cancelTo: { to: '/app/projects' } | { to: '/app/projects/$id'; params: { id: string } } }) {
  const customers = useCrm<Customer[]>('/customers')
  const [name, setName] = useState(initial?.name ?? '')
  const [website, setWebsite] = useState(initial?.website ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [customer, setCustomer] = useState(initial?.customer_id ?? '')
  const [steps, setSteps] = useState((initial?.next_steps ?? []).join('\n'))
  const [submitted, setSubmitted] = useState(false)
  const nameError = submitted && !name.trim() ? tr('Project name is required') : null
  // the customer of the project is an option from the start, so the field does not jump while the list loads
  const options = customers.data?.map((c) => ({ value: c.id, label: c.name })) ?? (initial?.customer_id ? [{ value: initial.customer_id, label: initial.customer_name ?? '' }] : [])
  return (
    <Form onSubmit={() => (setSubmitted(true), name.trim() && onSave({ name, website, description, customer_id: customer || null, next_steps: toLines(steps) }))}>
      <FieldGroup>
        <Field label={tr('Project name')} id="project-name" error={nameError}><Input id="project-name" data-testid="project-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tr('Website')} id="project-website"><Input id="project-website" data-testid="project-website" type="url" placeholder={tr('https://example.com')} value={website} onChange={(e) => setWebsite(e.target.value)} /></Field>
        <Field label={tr('Customer')} id="project-customer" description={tr('Leave it empty for a product of your own.')}>
          <Select id="project-customer" data-testid="project-customer" value={customer} onChange={(e) => setCustomer(e.target.value)} options={[{ value: '', label: tr('No customer') }, ...options]} />
        </Field>
        <Field label={tr('Description')} id="project-description"><Textarea id="project-description" data-testid="project-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label={tr('What to do next')} id="project-next" description={tr('One step per line, the most important first.')}><Textarea id="project-next" data-testid="project-next" rows={6} value={steps} onChange={(e) => setSteps(e.target.value)} /></Field>
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <LinkButton {...cancelTo} data-testid="cancel">{tr('Cancel')}</LinkButton>
      </FormActions>
    </Form>
  )
}

export function NewProject() {
  const navigate = useNavigate()
  const create = useAct((d: ProjectDraft) => crm<ProjectDetail>('POST', '/projects', d), { ok: 'Project created', quiet: true, done: (p) => void navigate({ to: '/app/projects/$id', params: { id: p.id } }) })
  return (
    <>
      <PageHeader title={tr('New project')} description={tr('Add a site or an app your team makes.')} />
      <ProjectForm onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Create project')} cancelTo={{ to: '/app/projects' }} />
    </>
  )
}

export function EditProject({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<ProjectDetail>(`/projects/${id}`)
  const save = useAct((d: ProjectDraft) => crm<ProjectDetail>('PUT', `/projects/${id}`, d), { ok: 'Project updated', quiet: true, done: () => void navigate({ to: '/app/projects/$id', params: { id } }) })
  return (
    <>
      <PageHeader title={tr('Edit project')} description={tr('The roadmap is changed on the page of the project.')} />
      {q.isPending ? <Loading what="project" /> : q.error ? <LoadError error={q.error} /> : <ProjectForm initial={q.data} onSave={save.run} pending={save.pending} error={save.error} submitLabel={tr('Save changes')} cancelTo={{ to: '/app/projects/$id', params: { id } }} />}
    </>
  )
}
