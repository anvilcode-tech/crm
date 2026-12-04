// Workspaces: a client works in workspaces of their organization (their team: modules/people); the data of one workspace is never visible from another.
// The first screen of a person without a workspace is the form of the first one (FirstWorkspace, shown by the cabinet frame).
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { FolderKanban, Plus } from 'lucide-react'
import { useState } from 'react'
import { CURRENCIES, type Workspace, type WorkspaceRole } from '../../../shared/schemas'
import { Badge, Button, Card, CardHeader, DeleteButton, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, Loading, LoadError, PageHeader, Select, Textarea } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr, trPlural } from '../../core/i18n'
import { canManage, setWorkspaceId, useCurrentWorkspace, useSwitchWorkspace } from '../../core/workspace'

const ROLE_LABEL: Record<WorkspaceRole, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' }
export const roleLabel = (r: WorkspaceRole) => tr(ROLE_LABEL[r] ?? r)

function WorkspaceForm({ initial, onSave, pending, error, submitLabel, children }: { initial?: Workspace; onSave: (b: object) => void; pending: boolean; error: string | null; submitLabel: string; children?: React.ReactNode }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [currency, setCurrency] = useState(initial?.currency ?? 'RUB')
  const [submitted, setSubmitted] = useState(false)
  const nameError = submitted && !name.trim() ? tr('Workspace name is required') : null
  return (
    <Form onSubmit={() => (setSubmitted(true), name.trim() && onSave({ name, description, currency }))}>
      <FieldGroup>
        <Field label={tr('Workspace name')} id="workspace-name" error={nameError}><Input id="workspace-name" data-testid="workspace-name" placeholder={tr('My shop')} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tr('Description')} id="workspace-description"><Textarea id="workspace-description" data-testid="workspace-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label={tr('Currency')} id="workspace-currency" description={tr('Orders and finance of the workspace are kept in it.')}><Select id="workspace-currency" data-testid="workspace-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} options={CURRENCIES} /></Field>
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="workspace-submit" loading={pending}>{submitLabel}</Button>
        {children}
      </FormActions>
    </Form>
  )
}

/** The form of a new workspace; the new one becomes the current one. */
function useCreateWorkspace(after?: () => void) {
  const qc = useQueryClient()
  return useAct((b: object) => crm<Workspace>('POST', '/workspaces', b), {
    ok: (p) => tr('Workspace {name} created', { name: p.name }),
    quiet: true,
    done: (p) => {
      setWorkspaceId(p.id)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] === 'crm' && q.queryKey[1] !== '/workspaces' })
      after?.()
    },
  })
}

/** The first screen of a client without a workspace. */
export function FirstWorkspace() {
  const create = useCreateWorkspace()
  return (
    <div className="crm-first-workspace" data-testid="first-workspace">
      <span className="crm-first-workspace-mark" aria-hidden="true"><FolderKanban size={28} /></span>
      <h1>{tr('Create your first workspace')}</h1>
      <p>{tr('A workspace keeps its customers, orders, sellers and finance apart from any other. Invite your team into it when it is ready.')}</p>
      <Card className="crm-first-workspace-card"><div style={{ padding: 24 }}><WorkspaceForm onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Create workspace')} /></div></Card>
    </div>
  )
}

export function WorkspacesPage() {
  const { workspaces, workspace, pending, error } = useCurrentWorkspace()
  const switchTo = useSwitchWorkspace()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const create = useCreateWorkspace(() => (setAdding(false), void navigate({ to: '/app' })))
  if (pending) return <Loading what="workspaces" />
  if (error) return <LoadError error={error} />
  return (
    <>
      <PageHeader title={tr('Workspaces')} description={tr('Each workspace is isolated: its people see only its data.')}>
        <Button data-testid="new-workspace" onClick={() => setAdding(true)}><Plus size={16} />{tr('New workspace')}</Button>
      </PageHeader>
      {adding && (
        <Card><div style={{ padding: 24 }}><WorkspaceForm onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Create workspace')}><Button variant="outline" onClick={() => setAdding(false)}>{tr('Cancel')}</Button></WorkspaceForm></div></Card>
      )}
      <div className="crm-workspace-grid" data-testid="workspaces">
        {workspaces.map((p) => (
          <div key={p.id} className="crm-workspace-card" data-current={p.id === workspace?.id} data-testid="workspace-card" data-id={p.id}>
            <div className="crm-workspace-card-top">
              <strong>{p.name}</strong>
              <Badge tone={p.role === 'owner' ? 'warning' : 'secondary'}>{roleLabel(p.role)}</Badge>
            </div>
            <span className="muted">{p.organization?.name}</span>
            {p.description && <p className="crm-workspace-desc">{p.description}</p>}
            <span className="muted">{trPlural('{n} member', '{n} members', p.members, { n: p.members })} · {p.currency}</span>
            {p.id === workspace?.id ? (
              <Badge tone="outline">{tr('Current workspace')}</Badge>
            ) : (
              <Button size="sm" variant="outline" data-testid="open-workspace" onClick={() => (switchTo(p.id), void navigate({ to: '/app' }))}>{tr('Open')}</Button>
            )}
          </div>
        ))}
      </div>
    </>
  )
}

/** /app/workspace: the settings of the current workspace (owner and admin) and its deletion (owner). */
export function WorkspaceSettings() {
  const { workspace } = useCurrentWorkspace()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const save = useAct((b: object) => crm<Workspace>('PUT', '/workspace', b), { ok: 'Workspace updated', quiet: true })
  const remove = useAct(() => crm('DELETE', '/workspace'), {
    ok: 'Workspace deleted',
    done: () => {
      setWorkspaceId(null)
      qc.removeQueries({ queryKey: ['crm'] })
      void navigate({ to: '/app/workspaces' })
    },
  })
  if (!workspace) return <Loading what="workspace" />
  return (
    <>
      <PageHeader title={tr('Workspace settings')} description={workspace.organization?.name} />
      {canManage(workspace) ? (
        <Card><div style={{ padding: 24 }}><WorkspaceForm key={workspace.id} initial={workspace} onSave={save.run} pending={save.pending} error={save.error} submitLabel={tr('Save changes')} /></div></Card>
      ) : (
        <EmptyState title={workspace.name} description={tr('Only the owner or an admin of the workspace can change it.')} />
      )}
      {workspace.role === 'owner' && (
        <Card className="crm-danger">
          <CardHeader title={tr('Delete the workspace')} description={tr('Every customer, order, seller and entry of the workspace is deleted with it. This cannot be undone.')} action={<DeleteButton confirm={tr('Delete the workspace and all its data?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />} />
        </Card>
      )}
    </>
  )
}
