// /app/admin: the users (packages/admin_ui/src/pages/users.rs): three stat cards, the table card "All users" with a search box, the New / Edit dialog (with the
// sessions of the user) and the delete confirmation. Needs `auth.users.list`; Create / Edit / Delete need `.create` / `.edit` / `.remove`, the "Email confirmed" box
// `.activate`; the roles a person may hand out are the ones that carry only permissions he has himself.
import { useState } from 'react'
import { tr } from '../host.ts'
import { AdminSlot, overridable } from '../extend.tsx'
import { adminApi, fmtDt, matches, useAccess, useAdminList, usePermissions, type UserDetail, type SessionView } from '../api.ts'
import { AdminPage } from '../layout.tsx'
import { Checkbox, Field, Form, Input } from '../ui/forms.tsx'
import { useConfirm } from '../ui/overlays.tsx'
import { Badge, Button, PageHeader, PersonAvatar, StatCard, StatGrid } from '../ui/primitives.tsx'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx'
import { useToast } from '../ui/toast.tsx'
import { BadgeList, CheckItem, ErrorBanner, FormActions, TableCard, useAct, FormPage, ItemPage, useBackTo, useGo } from './shared.tsx'
import { useQuery } from '@tanstack/react-query'

const SHOWN = 200 // the table draws this many rows at most (the demo has a thousand people)

function AdminUsersCore() {
  return <AdminPage title={tr('Users')} permission="auth.users.list"><UsersContent /></AdminPage>
}

function UsersContent() {
  const toast = useToast()
  const confirm = useConfirm()
  const perms = usePermissions()
  const users = useAdminList<UserDetail>('users', '/users', 'screen.adminUsers')
  const { error, act } = useAct()
  const go = useGo()
  const [query, setQuery] = useState('')

  const remove = async (u: UserDetail) => {
    const ok = await confirm({ title: tr('Delete the user?'), description: tr('Delete user {email}? Their sessions will be ended.', { email: u.email }), action: tr('Delete'), destructive: true })
    if (ok) await act(() => adminApi('DELETE', `/users/${u.id}`, 'screen.adminUsers'), () => toast.success(tr('User deleted')))
  }
  const count = (f: (u: UserDetail) => boolean) => users.items.filter(f).length
  const visible = users.items.filter((u) => matches(query, [u.email, u.profile.name ?? '', u.roles.map((r) => r.name).join(' ')]))

  return (
    <div data-spec="screen.adminUsers">
      <PageHeader title={tr('Users')} description={tr('Accounts that can sign in, with their roles.')}>
        <AdminSlot name="users.toolbar" />
        <Button variant="outline" iconLeft="refresh-cw" loading={users.loading} data-testid="adm-refresh" onClick={users.reload}>{tr('Refresh')}</Button>
        {perms.can('auth.users.create') && <Button iconLeft="plus" data-testid="adm-create" onClick={() => go('/app/admin/users/new')}>{tr('Create user')}</Button>}
      </PageHeader>
      <ErrorBanner error={users.error} />
      <ErrorBanner error={error} />
      <StatGrid>
        <StatCard label={tr('Total users')} value={users.items.length} icon="users" data-testid="adm-stat-total" />
        <StatCard label={tr('Email confirmed')} value={count((u) => u.is_email_verified)} icon="circle-check" tone="success" data-testid="adm-stat-confirmed" />
        <StatCard label={tr('Administrators')} value={count((u) => u.roles.some((r) => r.name === 'admin'))} icon="shield-check" tone="info" data-testid="adm-stat-admins" />
      </StatGrid>
      <TableCard title={tr('All users')} empty={!visible.length && !users.loading} emptyText={tr('No users match.')} query={query} onQuery={setQuery} placeholder={tr('Search users…')}
        note={visible.length > SHOWN ? tr('Showing the first {n} of {total}. Narrow the search.', { n: SHOWN, total: visible.length }) : undefined} data-testid="adm-table">
        <TableHeader>
          <TableRow><TableHead>{tr('User')}</TableHead><TableHead>{tr('Roles')}</TableHead><TableHead>{tr('Status')}</TableHead><TableHead>{tr('Created')}</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {visible.slice(0, SHOWN).map((u) => {
            const name = u.profile.name || u.email
            return (
              <TableRow key={u.id} data-testid="adm-row" data-email={u.email}>
                <TableCell>
                  <div className="adm-user">
                    <PersonAvatar name={name} src={u.profile.avatar_url} />
                    <div>
                      <strong>{name}</strong>
                      {name !== u.email && <span className="adm-muted">{u.email}</span>}
                    </div>
                  </div>
                </TableCell>
                <TableCell><BadgeList names={u.roles.map((r) => r.name)} /></TableCell>
                <TableCell>{u.is_email_verified ? <Badge variant="success">{tr('Confirmed')}</Badge> : <Badge variant="outline">{tr('Not confirmed')}</Badge>}</TableCell>
                <TableCell>{fmtDt(u.created_at)}</TableCell>
                <TableCell>
                  <div className="adm-row-actions">
                    {perms.can('auth.users.edit') && <Button variant="outline" size="icon-sm" iconLeft="pencil" title={tr('Edit')} data-testid="adm-edit" onClick={() => go(`/app/admin/users/${u.id}/edit`)} aria-label={tr('Edit')} />}
                    {perms.can('auth.users.remove') && <Button variant="destructive" size="icon-sm" iconLeft="trash-2" title={tr('Delete')} data-testid="adm-delete" onClick={() => void remove(u)} aria-label={tr('Delete')} />}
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

export function UserForm({ existing, onClose, onDone }: { existing: UserDetail | null; onClose: () => void; onDone: () => void }) {
  const editing = !!existing
  const me = usePermissions()
  const access = useAccess()
  const roles = access.data?.roles ?? []
  // a role the editor cannot hand out (it carries a permission he lacks, or it is the superuser role) stays as it is
  const grantable = (r: { superuser: boolean; permissions: string[] }) => me.isAdmin || (!r.superuser && r.permissions.every((p) => me.can(p)))
  const [email, setEmail] = useState(existing?.email ?? '')
  const [name, setName] = useState(existing?.profile.name ?? '')
  const [password, setPassword] = useState('')
  const [verified, setVerified] = useState(existing?.is_email_verified ?? false)
  const [selected, setSelected] = useState<string[]>(existing?.roles.map((r) => r.id) ?? [])
  const { error, act } = useAct()
  const selectedRoles = roles.filter((r) => selected.includes(r.id))
  const effective = [...new Set(selectedRoles.flatMap((r) => r.permissions))].sort()
  const sessions = useQuery({
    queryKey: ['admin', 'list', 'user-sessions', existing?.id],
    enabled: editing && me.can('auth.sessions.list'),
    queryFn: async () => (await adminApi<{ items: SessionView[] }>('GET', `/users/${existing!.id}/sessions`, 'screen.adminUsers')).items,
  })

  const submit = () => {
    void act(async () => {
      const profile = { ...existing?.profile, name: name.trim() }
      if (existing) {
        await adminApi('PUT', `/users/${existing.id}`, 'screen.adminUsers', { email, is_email_verified: verified, profile, ...(password ? { password } : {}) })
        await adminApi('PUT', `/users/${existing.id}/roles`, 'screen.adminUsers', { ids: selected })
      } else {
        await adminApi('POST', '/users', 'screen.adminUsers', { email, password, is_email_verified: verified, profile, role_ids: selected })
      }
    }, onDone)
  }
  const revoke = (id: string) => void act(() => adminApi('DELETE', `/sessions/${id}`, 'screen.adminUsers'), () => void sessions.refetch())

  return (
    <FormPage title={editing ? tr('Edit user') : tr('New user')} data-testid="adm-user-page">
      <Form className="adm-form" onSubmit={submit}>
        <ErrorBanner error={error} />
        <Field label={tr('Email')}><Input type="email" data-testid="adm-user-email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label={tr('Name')}><Input data-testid="adm-user-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={editing ? tr('New password') : tr('Password')} description={editing ? tr("Leave empty to keep it. Changing the password ends all of the user's sessions.") : tr('At least 8 characters.')}>
          <Input type="password" autoComplete="new-password" data-testid="adm-user-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Checkbox label={tr('Email confirmed')} checked={verified} disabled={!me.can('auth.users.activate')} onChange={setVerified} data-testid="adm-user-verified" />
        <div className="ui-field">
          <span className="ui-field-label">{tr('Roles')}</span>
          <div className="adm-checks">{roles.map((r) => <CheckItem key={r.id} id={r.id} label={r.name} value={selected} onChange={setSelected} disabled={!grantable(r)} />)}</div>
          <p className="adm-perm-hint" data-testid="adm-user-effective">
            {effective.length ? tr('Effective permissions: {list}', { list: selectedRoles.some((r) => r.superuser) ? tr('all (superuser)') : effective.join(', ') }) : tr('No permissions: this person cannot open the admin.')}
          </p>
        </div>
        {editing && me.can('auth.sessions.list') && (
          <div className="ui-field">
            <span className="ui-field-label">{tr('Sessions')}</span>
            {!sessions.data?.length && <p className="adm-muted">{tr('No active sessions.')}</p>}
            <ul className="adm-sessions">
              {sessions.data?.map((s) => (
                <li key={s.id} data-testid="adm-user-session">
                  <span>{s.device}<span className="adm-muted">{` · ${s.ip || '—'} · ${fmtDt(s.last_active)}`}</span></span>
                  {me.can('auth.sessions.remove') && <Button variant="outline" size="sm" data-testid="adm-user-session-end" onClick={() => revoke(s.id)}>{tr('End')}</Button>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <FormActions>
          <Button variant="outline" data-testid="adm-cancel" onClick={onClose}>{tr('Cancel')}</Button>
          <Button type="submit" data-testid="adm-save">{tr('Save')}</Button>
        </FormActions>
      </Form>
    </FormPage>
  )
}

/** `/app/admin/users/new` and `/app/admin/users/<id>/edit`: creating and editing are pages of their own (the design rule of the admin, see pages/shared.tsx). */
export function AdminUserPage({ mode }: { mode: 'new' | 'edit' }) {
  const toast = useToast()
  const back = useBackTo('/app/admin')
  return (
    <ItemPage<UserDetail> mode={mode} title={mode === 'new' ? tr('New user') : tr('Edit user')} list={tr('Users')} listHref="/app/admin" permission={mode === 'new' ? 'auth.users.create' : 'auth.users.edit'} path={(id) => `/users/${id}`} from="screen.adminUsers">
      {(existing) => <UserForm key={existing?.id ?? 'new'} existing={existing} onClose={back} onDone={() => { toast.success(tr('User saved')); back() }} />}
    </ItemPage>
  )
}

/** The page of the route; an extension may wrap or replace it (`defineAdminExtension({ pages: { users } })`). */
export const AdminUsers = overridable('users', AdminUsersCore)
