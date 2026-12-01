// /app/admin/roles (packages/admin_ui/src/pages/roles.rs): the roles with their permissions and user counts (a click on the name of a role opens its edit page); `admin` is a superuser and cannot be deleted.
// A custom role carries ANY permissions, picked in a tree module > model > action. Needs `auth.roles.list`; Create / Edit / Delete need `.create` / `.edit` / `.remove`.
import { useState } from 'react'
import { tr } from '../host.ts'
import { overridable } from '../extend.tsx'
import { adminApi, matches, useAccess, useAdminList, usePermissions, type PermissionRef, type RoleDetail } from '../api.ts'
import { AdminPage } from '../layout.tsx'
import { Field, Form, Input } from '../ui/forms.tsx'
import { AdminLink } from '../ui/navigation.tsx'
import { useConfirm } from '../ui/overlays.tsx'
import { Badge, Button, PageHeader } from '../ui/primitives.tsx'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx'
import { useToast } from '../ui/toast.tsx'
import { PermissionPicker } from './PermissionPicker.tsx'
import { BadgeList, ErrorBanner, FormActions, TableCard, useAct, FormPage, ItemPage, useBackTo, useGo } from './shared.tsx'

function AdminRolesCore() {
  return <AdminPage title={tr('Roles')} permission="auth.roles.list"><RolesContent /></AdminPage>
}

function RolesContent() {
  const toast = useToast()
  const confirm = useConfirm()
  const perms = usePermissions()
  const roles = useAdminList<RoleDetail>('roles', '/roles', 'screen.adminRoles')
  const { error, act } = useAct()
  const go = useGo()
  const [query, setQuery] = useState('')
  const visible = roles.items.filter((r) => matches(query, [r.name]))

  const remove = async (r: RoleDetail) => {
    const ok = await confirm({ title: tr('Delete the role?'), description: tr('Delete the role `{name}`? It will be removed from {count} user(s).', { name: r.name, count: r.user_count }), action: tr('Delete'), destructive: true })
    if (ok) await act(() => adminApi('DELETE', `/roles/${r.id}`, 'screen.adminRoles'), () => toast.success(tr('Role deleted')))
  }

  return (
    <div data-spec="screen.adminRoles">
      <PageHeader title={tr('Roles')} description={tr('A role bundles permissions; users get access through their roles.')}>
        <Button variant="outline" iconLeft="refresh-cw" loading={roles.loading} data-testid="adm-refresh" onClick={roles.reload}>{tr('Refresh')}</Button>
        {perms.can('auth.roles.create') && <Button iconLeft="plus" data-testid="adm-create" onClick={() => go('/app/admin/roles/new')}>{tr('Create role')}</Button>}
      </PageHeader>
      <ErrorBanner error={roles.error} />
      <ErrorBanner error={error} />
      <TableCard title={tr('All roles')} empty={!visible.length && !roles.loading} emptyText={tr('No roles match.')} query={query} onQuery={setQuery} placeholder={tr('Search roles…')} data-testid="adm-table">
        <TableHeader><TableRow><TableHead>{tr('Role')}</TableHead><TableHead>{tr('Permissions')}</TableHead><TableHead>{tr('Users')}</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {visible.map((r) => {
            const isAdmin = r.name === 'admin'
            return (
              <TableRow key={r.id} data-testid="adm-row" data-name={r.name}>
                <TableCell>
                  {perms.can('auth.roles.edit')
                    ? <AdminLink href={`/app/admin/roles/${r.id}/edit`} className="adm-name-link" title={tr('Edit')} data-testid="adm-role-open"><Badge>{r.name}</Badge></AdminLink>
                    : <Badge>{r.name}</Badge>}
                </TableCell>
                <TableCell><BadgeList names={isAdmin ? [tr('all (superuser)')] : r.permissions.map((p) => p.name)} /></TableCell>
                <TableCell data-testid="adm-role-users">{r.user_count}</TableCell>
                <TableCell>
                  <div className="adm-row-actions">
                    {perms.can('auth.roles.edit') && <Button variant="outline" size="icon-sm" iconLeft="pencil" title={tr('Edit')} data-testid="adm-edit" onClick={() => go(`/app/admin/roles/${r.id}/edit`)} aria-label={tr('Edit')} />}
                    {perms.can('auth.roles.remove') && <Button variant="destructive" size="icon-sm" iconLeft="trash-2" disabled={isAdmin} title={tr('Delete')} data-testid="adm-delete" onClick={() => void remove(r)} aria-label={tr('Delete')} />}
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </TableCard>
    </div>
  )
}

export function RoleForm({ existing, onClose, onDone }: { existing: RoleDetail | null; onClose: () => void; onDone: () => void }) {
  const me = usePermissions()
  const access = useAccess()
  const [name, setName] = useState(existing?.name ?? '')
  const [selected, setSelected] = useState<string[]>(existing?.permissions.map((p) => p.id) ?? [])
  const { error, act } = useAct()
  const isAdmin = existing?.name === 'admin'
  const submit = () =>
    void act(async () => {
      let id = existing?.id ?? ''
      if (existing) {
        if (existing.name !== name) await adminApi('PUT', `/roles/${id}`, 'screen.adminRoles', { name })
      } else id = (await adminApi<{ id: string }>('POST', '/roles', 'screen.adminRoles', { name })).id
      if (me.can('auth.roles.edit')) await adminApi('PUT', `/roles/${id}/permissions`, 'screen.adminRoles', { ids: selected })
    }, onDone)
  return (
    <FormPage title={existing ? tr('Edit role') : tr('New role')} data-testid="adm-role-page">
      <Form className="adm-form" onSubmit={submit}>
        <ErrorBanner error={error} />
        <Field label={tr('Name')} description={tr('Letters and dashes, no spaces: moderator, shop-admin, team-member…')}>
          <Input maxLength={64} disabled={isAdmin} data-testid="adm-role-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="ui-field">
          <span className="ui-field-label">{tr('Permissions of the role')}</span>
          {isAdmin && <p className="adm-muted">{tr('The admin role is a superuser: it passes every permission check.')}</p>}
          <PermissionPicker permissions={access.data?.permissions ?? []} value={selected} onChange={setSelected} disabled={isAdmin || !me.can('auth.roles.edit')} canGrant={(p: PermissionRef) => me.isAdmin || me.can(p.name)} />
          {!isAdmin && !me.isAdmin && <p className="adm-perm-hint">{tr('You can only hand out permissions that you have yourself.')}</p>}
        </div>
        <FormActions>
          <Button variant="outline" data-testid="adm-cancel" onClick={onClose}>{tr('Cancel')}</Button>
          <Button type="submit" data-testid="adm-save">{tr('Save')}</Button>
        </FormActions>
      </Form>
    </FormPage>
  )
}

/** `/app/admin/roles/new` and `/app/admin/roles/<id>/edit`: creating and editing are pages of their own (the design rule of the admin, see pages/shared.tsx). */
export function AdminRolePage({ mode }: { mode: 'new' | 'edit' }) {
  const toast = useToast()
  const back = useBackTo('/app/admin/roles')
  return (
    <ItemPage<RoleDetail> mode={mode} title={mode === 'new' ? tr('New role') : tr('Edit role')} list={tr('Roles')} listHref="/app/admin/roles" permission={mode === 'new' ? 'auth.roles.create' : 'auth.roles.edit'} path={(id) => `/roles/${id}`} from="screen.adminRoles">
      {(existing) => <RoleForm key={existing?.id ?? 'new'} existing={existing} onClose={back} onDone={() => { toast.success(tr('Role saved')); back() }} />}
    </ItemPage>
  )
}

/** The page of the route; an extension may wrap or replace it (`defineAdminExtension({ pages: { roles } })`). */
export const AdminRoles = overridable('roles', AdminRolesCore)
