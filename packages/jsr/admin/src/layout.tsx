// The admin shell: the gate (a sign-in redirect, the access check), the sidebar with the account menu, the top bar. Custom pages of a service wrap their content in
// AdminPage and add their menu entries with extendAdminNav (nav.ts), like packages/admin_ui/src/layout.rs.
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { Fragment, useEffect, type ReactNode } from 'react'
import { tr } from './host.ts'
import { adminApi, can, canManage, dropSession, useAdminMe, useToken } from './api.ts'
import { extraNav, type AdminNavGroup } from './nav.ts'
import { AdminSlot, mergeNav } from './extend.tsx'
import { AdminLink, Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator, BreadcrumbText, Sidebar, SidebarAccount, SidebarContent, SidebarFooter, SidebarGroup, SidebarHeader, SidebarMenu, SidebarMenuItem, SidebarMenuSub, SidebarMenuSubButton } from './ui/navigation.tsx'
import { ConfirmProvider } from './ui/overlays.tsx'
import { Alert, AdminIcon, personInitials } from './ui/primitives.tsx'
import { AdminRoot, AppShell, LocaleSwitch, ThemeToggle } from './ui/shell.tsx'
import { Toaster } from './ui/toast.tsx'

/** A page of the trail in the breadcrumbs above the current one (`Admin > Users > Edit user`): the pages a create or edit page belongs to. */
export interface AdminTrail { label: string; href: string }

/** The core groups of the menu: the same in every service. */
const CORE_NAV: AdminNavGroup[] = [
  {
    label: 'Access', icon: 'users',
    items: [
      { label: 'Users', href: '/app/admin', permission: 'auth.users.list' },
      { label: 'Roles', href: '/app/admin/roles', permission: 'auth.roles.list' },
      { label: 'Permissions', href: '/app/admin/permissions', permission: 'auth.permissions.list' },
      { label: 'Sessions', href: '/app/admin/sessions', permission: 'auth.sessions.list' },
    ],
  },
  { label: 'System', icon: 'activity', items: [{ label: 'Tasks', href: '/app/admin/tasks', permission: 'system.tasks.list' }] },
]

/** `href` is a full path (`/app/admin/roles`); the admin index (the users) matches itself and `/app/admin/users/...` (its create and edit pages). */
export function isCurrent(path: string, href: string): boolean {
  const h = href.replace(/\/$/, '')
  return h === '/app/admin' ? path === '/app/admin' || path.startsWith('/app/admin/users') : path === h || path.startsWith(`${h}/`)
}

/** The item of a group that is the current page: the one with the longest matching address (`/app/admin/catalog` is a prefix of `/app/admin/catalog/skills`, which is the better match). */
function currentItem(items: AdminNavGroup['items'], path: string) {
  return items.filter((i) => isCurrent(path, i.href)).sort((a, b) => b.href.length - a.href.length)[0]
}

/** The test id of a menu item: its address after /app/admin; the item that sits on the address of its group (Catalog > Overview, /app/admin/catalog) gets `-overview`, so it differs from the group's own id. */
const navId = (href: string, groupSlug: string) => {
  const id = href.replace('/app/admin', '').replace(/^\//, '') || 'users'
  return id === groupSlug ? `${id}-overview` : id
}

function NavGroup({ group, path }: { group: AdminNavGroup; path: string }) {
  const slug = group.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const current = currentItem(group.items, path)
  return (
    <SidebarMenuItem>
      <SidebarMenuSub label={tr(group.label)} icon={group.icon} defaultOpen={!!current} data-testid={`adm-nav-${slug}`}>
        {group.items.map((item) => (
          <SidebarMenuSubButton key={item.href} href={item.href} label={tr(item.label)} active={current === item} data-testid={`adm-nav-${navId(item.href, slug)}`} />
        ))}
      </SidebarMenuSub>
    </SidebarMenuItem>
  )
}

/** The shell around a page: sidebar, top bar with the breadcrumbs, the language and the theme. No gate. */
export function AdminLayout({ title, trail, children }: { title: string; trail?: AdminTrail[]; children: ReactNode }) {
  const me = useAdminMe().data
  const path = useRouterState({ select: (s) => s.location.pathname }).replace(/\/$/, '') || '/'
  const navigate = useNavigate()
  const qc = useQueryClient()
  const email = me?.user.email ?? ''
  const name = me?.user.profile.name || email
  // the menu is calculated from the permissions of the person: an item without its permission is not drawn, a group without items either
  const groups = mergeNav([...CORE_NAV, ...extraNav()])
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.permission || (!!me && can(me, i.permission))) }))
    .filter((g) => g.items.length)
  const group = groups.find((g) => g.items.some((i) => isCurrent(path, i.href)))
  const signOut = async () => {
    await adminApi('POST', '/logout', 'screen.adminProfile').catch(() => undefined)
    dropSession()
    qc.clear()
    void navigate({ to: '/app/admin/login' })
  }
  return (
    <Toaster>
      <ConfirmProvider>
        <AppShell
          sidebar={
            <Sidebar>
              <SidebarHeader>
                <AdminLink className="ui-brand" href="/app/admin" data-testid="adm-brand">
                  <span className="ui-brand-mark" aria-hidden="true"><AdminIcon name="shield-check" size={18} /></span>
                  <span>{tr('Admin')}<small>{tr('Control panel')}</small></span>
                </AdminLink>
              </SidebarHeader>
              <SidebarContent>
                <SidebarGroup label={tr('Menu')}>
                  <SidebarMenu>{groups.map((g) => <NavGroup key={g.label} group={g} path={path} />)}</SidebarMenu>
                </SidebarGroup>
              </SidebarContent>
              <AdminSlot name="shell.sidebar" />
              <SidebarFooter>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <AdminLink className="ui-sidebar-button" href="/app" data-testid="adm-back">
                      <span className="ui-sidebar-icon" aria-hidden="true"><AdminIcon name="arrow-left" size={18} /></span>
                      <span className="ui-sidebar-label">{tr('Back to the app')}</span>
                    </AdminLink>
                  </SidebarMenuItem>
                </SidebarMenu>
                <SidebarAccount name={name} email={email} initials={personInitials(email).slice(0, 1)} avatar={me?.user.profile.avatar_url}>
                  {(close) => (
                    <>
                      <AdminLink href="/app/admin/profile" data-testid="adm-profile-link" onClick={close}>{tr('Profile')}</AdminLink>
                      <button type="button" data-testid="adm-signout" onClick={() => void signOut()}>{tr('Sign out')}</button>
                    </>
                  )}
                </SidebarAccount>
              </SidebarFooter>
            </Sidebar>
          }
          header={
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem><BreadcrumbLink href="/app/admin">{tr('Admin')}</BreadcrumbLink></BreadcrumbItem>
                <BreadcrumbSeparator />
                {/* the URL on the menu: the group the page sits in (Admin > Catalog > Skills) */}
                {group && (
                  <>
                    <BreadcrumbItem><BreadcrumbText>{tr(group.label)}</BreadcrumbText></BreadcrumbItem>
                    <BreadcrumbSeparator />
                  </>
                )}
                {(trail ?? []).map((t) => (
                  <Fragment key={t.href}>
                    <BreadcrumbItem><BreadcrumbLink href={t.href}>{t.label}</BreadcrumbLink></BreadcrumbItem>
                    <BreadcrumbSeparator />
                  </Fragment>
                ))}
                <BreadcrumbItem><BreadcrumbPage>{title}</BreadcrumbPage></BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          }
          actions={<><AdminSlot name="shell.actions" /><LocaleSwitch /><ThemeToggle /></>}
        >
          {children}
        </AppShell>
      </ConfirmProvider>
    </Toaster>
  )
}

function NoAccess({ permission }: { permission?: string }) {
  return (
    <Alert variant="warning" title={tr('No access')} data-testid="adm-no-access" data-permission={permission ?? ''}>
      {permission
        ? tr('Your roles do not allow this page. Ask an administrator to grant `{permission}`.', { permission })
        : tr('Your account has no permissions in the admin. Ask an administrator to give you a role.')}
    </Alert>
  )
}

/**
 * A full admin page: needs a session (redirects to /app/admin/login), then the shell around `children`. Without any permission the page says "No access"; with
 * `permission` (the one that opens this page: `auth.users.list`) a person who lacks it gets "No access" too, and the page does not load its data.
 */
export function AdminPage({ title, permission, trail, children }: { title: string; permission?: string; trail?: AdminTrail[]; children: ReactNode }) {
  const token = useToken()
  const navigate = useNavigate()
  const me = useAdminMe()
  const signedOut = !token || (me.isError && !me.data)
  useEffect(() => {
    if (signedOut) void navigate({ to: '/app/admin/login', replace: true })
  }, [signedOut, navigate])
  if (signedOut) return <AdminRoot><div className="adm-center" /></AdminRoot>
  if (!me.data) return <AdminRoot><div className="adm-center"><p className="adm-muted">{tr('Loading…')}</p></div></AdminRoot>
  const open = canManage(me.data)
  const allowed = open && (!permission || can(me.data, permission))
  return (
    <AdminRoot>
      <AdminLayout title={title} trail={trail}>{allowed ? <><AdminSlot name="page.before" title={title} />{children}<AdminSlot name="page.after" title={title} /></> : <NoAccess permission={open ? permission : undefined} />}</AdminLayout>
    </AdminRoot>
  )
}
