// /app/admin/permissions (packages/admin_ui/src/pages/permissions.rs): the permissions (`module.model.action`) and the roles that carry them. The built-in ones are
// registered by the code and cannot be renamed or deleted; custom ones are made here. Needs `auth.permissions.list`; Create / Edit / Delete need `.create` / `.edit` / `.remove`.
import { useState } from 'react'
import { tr } from '../host.ts'
import { overridable } from '../extend.tsx'
import { adminApi, matches, useAdminList, usePermissions, type PermissionView } from '../api.ts'
import { AdminPage } from '../layout.tsx'
import { Field, Form, Input } from '../ui/forms.tsx'
import { useConfirm } from '../ui/overlays.tsx'
import { Badge, Button, PageHeader } from '../ui/primitives.tsx'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx'
import { useToast } from '../ui/toast.tsx'
import { BadgeList, ErrorBanner, FormActions, TableCard, useAct, FormPage, ItemPage, SortHead, useBackTo, useGo, useSort } from './shared.tsx'

function AdminPermissionsCore() {
  return <AdminPage title={tr('Permissions')} permission="auth.permissions.list"><PermissionsContent /></AdminPage>
}

function PermissionsContent() {
  const toast = useToast()
  const confirm = useConfirm()
  const me = usePermissions()
  const perms = useAdminList<PermissionView>('permissions', '/permissions', 'screen.adminPermissions')
  const { error, act } = useAct()
  const go = useGo()
  const [query, setQuery] = useState('')
  const { sort, toggle: sortBy, apply } = useSort<PermissionView>({ permission: (p) => p.name, module: (p) => p.module, model: (p) => p.model, action: (p) => p.action, roles: (p) => p.roles.join(', ') })
  const visible = apply(perms.items.filter((p) => matches(query, [p.name, ...p.roles])))

  const remove = async (p: PermissionView) => {
    const ok = await confirm({ title: tr('Delete the permission?'), description: tr('Delete the permission `{name}`? It will be removed from all roles.', { name: p.name }), action: tr('Delete'), destructive: true })
    if (ok) await act(() => adminApi('DELETE', `/permissions/${p.id}`, 'screen.adminPermissions'), () => toast.success(tr('Permission deleted')))
  }

  return (
    <div data-spec="screen.adminPermissions">
      <PageHeader title={tr('Permissions')} description={tr('Single abilities that roles are made of: module.model.action.')}>
        <Button variant="outline" iconLeft="refresh-cw" loading={perms.loading} data-testid="adm-refresh" onClick={perms.reload}>{tr('Refresh')}</Button>
        {me.can('auth.permissions.create') && <Button iconLeft="plus" data-testid="adm-create" onClick={() => go('/app/admin/permissions/new')}>{tr('Create permission')}</Button>}
      </PageHeader>
      <ErrorBanner error={perms.error} />
      <ErrorBanner error={error} />
      <TableCard title={tr('All permissions')} empty={!visible.length && !perms.loading} emptyText={tr('No permissions match.')} query={query} onQuery={setQuery} placeholder={tr('Search permissions…')} data-testid="adm-table">
        <TableHeader><TableRow><SortHead label={tr('Permission')} name="permission" sort={sort} onSort={sortBy} /><SortHead label={tr('Module')} name="module" sort={sort} onSort={sortBy} /><SortHead label={tr('Model')} name="model" sort={sort} onSort={sortBy} /><SortHead label={tr('Action')} name="action" sort={sort} onSort={sortBy} /><SortHead label={tr('Roles')} name="roles" sort={sort} onSort={sortBy} /><TableHead /></TableRow></TableHeader>
        <TableBody>
          {visible.map((p) => (
            <TableRow key={p.id} data-testid="adm-row" data-name={p.name}>
              <TableCell><Badge>{p.name}</Badge>{!p.built_in && <span className="adm-badges"><Badge variant="outline" data-testid="adm-custom">{tr('custom')}</Badge></span>}</TableCell>
              <TableCell>{p.module}</TableCell>
              <TableCell>{p.model}</TableCell>
              <TableCell>{p.action}</TableCell>
              <TableCell><BadgeList names={p.roles} /></TableCell>
              <TableCell>
                <div className="adm-row-actions">
                  {me.can('auth.permissions.edit') && <Button variant="outline" size="icon-sm" iconLeft="pencil" disabled={p.built_in} title={p.built_in ? tr('A built-in permission cannot be changed.') : undefined} data-testid="adm-edit" onClick={() => go(`/app/admin/permissions/${p.id}/edit`)} aria-label={tr('Edit')} />}
                  {me.can('auth.permissions.remove') && <Button variant="destructive" size="icon-sm" iconLeft="trash-2" disabled={p.built_in} title={p.built_in ? tr('A built-in permission cannot be changed.') : undefined} data-testid="adm-delete" onClick={() => void remove(p)} aria-label={tr('Delete')} />}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </TableCard>
    </div>
  )
}

export function PermissionForm({ existing, onClose, onDone }: { existing: PermissionView | null; onClose: () => void; onDone: () => void }) {
  const [module, setModule] = useState(existing?.module ?? '')
  const [model, setModel] = useState(existing?.model ?? '')
  const [action, setAction] = useState(existing?.action ?? '')
  const { error, act } = useAct()
  const body = { module: module.trim(), model: model.trim(), action: action.trim() }
  const submit = () => void act(() => (existing ? adminApi('PUT', `/permissions/${existing.id}`, 'screen.adminPermissions', body) : adminApi('POST', '/permissions', 'screen.adminPermissions', body)), onDone)
  const hint = tr('Lowercase letters, digits and dashes, no spaces.')
  return (
    <FormPage title={existing ? tr('Edit permission') : tr('New permission')} data-testid="adm-permission-page">
      <Form className="adm-form" onSubmit={submit}>
        <ErrorBanner error={error} />
        <Field label={tr('Module')} description={tr('Who owns it: auth, system, teamfind…')}>
          <Input maxLength={32} data-testid="adm-permission-module" value={module} onChange={(e) => setModule(e.target.value)} />
        </Field>
        <Field label={tr('Model')} description={tr('The thing it is about: users, tasks, moderation…')}>
          <Input maxLength={32} data-testid="adm-permission-model" value={model} onChange={(e) => setModel(e.target.value)} />
        </Field>
        <Field label={tr('Action')} description={`${tr('What is done to it: list, create, edit, remove, activate…')} ${hint}`}>
          <Input maxLength={32} data-testid="adm-permission-action" value={action} onChange={(e) => setAction(e.target.value)} />
        </Field>
        <p className="adm-perm-hint" data-testid="adm-permission-preview">{module.trim() || '…'}.{model.trim() || '…'}.{action.trim() || '…'}</p>
        <FormActions>
          <Button variant="outline" data-testid="adm-cancel" onClick={onClose}>{tr('Cancel')}</Button>
          <Button type="submit" data-testid="adm-save">{tr('Save')}</Button>
        </FormActions>
      </Form>
    </FormPage>
  )
}

/** `/app/admin/permissions/new` and `/app/admin/permissions/<id>/edit`: creating and editing are pages of their own (the design rule of the admin, see pages/shared.tsx). */
export function AdminPermissionPage({ mode }: { mode: 'new' | 'edit' }) {
  const toast = useToast()
  const back = useBackTo('/app/admin/permissions')
  return (
    <ItemPage<PermissionView> mode={mode} title={mode === 'new' ? tr('New permission') : tr('Edit permission')} list={tr('Permissions')} listHref="/app/admin/permissions" permission={mode === 'new' ? 'auth.permissions.create' : 'auth.permissions.edit'} path={(id) => `/permissions/${id}`} from="screen.adminPermissions">
      {(existing) => <PermissionForm key={existing?.id ?? 'new'} existing={existing} onClose={back} onDone={() => { toast.success(tr('Permission saved')); back() }} />}
    </ItemPage>
  )
}

/** The page of the route; an extension may wrap or replace it (`defineAdminExtension({ pages: { permissions } })`). */
export const AdminPermissions = overridable('permissions', AdminPermissionsCore)
