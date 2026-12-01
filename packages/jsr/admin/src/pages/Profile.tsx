// /app/admin/profile (packages/admin_ui/src/pages/profile.rs): the signed-in account, its roles and permissions, "Sign out" and "Sign out on all devices".
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { tr } from '../host.ts'
import { overridable } from '../extend.tsx'
import { adminApi, dropSession, fmtDt, useAdminMe } from '../api.ts'
import { AdminPage } from '../layout.tsx'
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, PersonAvatar } from '../ui/primitives.tsx'
import { useToast } from '../ui/toast.tsx'
import { BadgeList, ErrorBanner, useAct } from './shared.tsx'

function AdminProfileCore() {
  return <AdminPage title={tr('Profile')}><ProfileContent /></AdminPage>
}

function ProfileContent() {
  const me = useAdminMe().data
  const toast = useToast()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { error, act } = useAct()
  const leave = () => {
    dropSession()
    qc.clear()
    void navigate({ to: '/app/admin/login' })
  }
  const signOut = async () => {
    await adminApi('POST', '/logout', 'screen.adminProfile').catch(() => undefined)
    leave()
  }
  if (!me) return null
  const name = me.user.profile.name || me.user.email
  return (
    <div data-spec="screen.adminProfile">
      <PageHeader title={tr('Profile')} description={tr('The account you are signed in with.')}>
        <Button variant="outline" data-testid="adm-profile-signout" onClick={() => void signOut()}>{tr('Sign out')}</Button>
      </PageHeader>
      <ErrorBanner error={error} />
      <Card>
        <CardHeader>
          <CardTitle>{name}</CardTitle>
          <CardDescription>{me.user.email}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="adm-profile">
            <PersonAvatar name={name} size={64} src={me.user.profile.avatar_url} />
            <div>
              <dl className="adm-dl">
                <dt>{tr('Roles')}</dt><dd data-testid="adm-profile-roles"><BadgeList names={me.roles} /></dd>
                <dt>{tr('Permissions')}</dt><dd data-testid="adm-profile-permissions"><BadgeList names={me.permissions} /></dd>
                <dt>{tr('Account created')}</dt><dd>{fmtDt(me.user.created_at)}</dd>
              </dl>
              <Button variant="outline" data-testid="adm-signout-all" onClick={() => void act(() => adminApi('POST', '/logout-all', 'screen.adminProfile'), () => { toast.info(tr('Signed out everywhere')); leave() })}>{tr('Sign out on all devices')}</Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/** The page of the route; an extension may wrap or replace it (`defineAdminExtension({ pages: { profile } })`). */
export const AdminProfile = overridable('profile', AdminProfileCore)
