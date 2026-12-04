// The frame of the cabinet: the sidebar (the workspace switcher, then the areas of the workspace), the top bar (breadcrumbs, language, theme, notifications, the person), the page and the footer.
// A person without a workspace sees only the form of the first one: every area works inside a workspace.
import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Banknote, Bell, ChevronRight, ArrowLeftRight, ChevronsUpDown, CircleHelp, Contact, FolderKanban, LayoutDashboard, LifeBuoy, ListChecks, MessageSquareText, Menu, Package, Plug, Rocket, Settings, ShoppingCart, TrendingUp, Users, UserRound, Workflow, ChartColumn, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, setToken } from '../../core/api'
import { LanguageSwitch, ThemeToggle, useMe } from '../../core/auth/me'
import { useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { isDemo, leaveDemo } from '../../core/mode'
import { DemoBanner } from '../../modules/demo/Demo'
import { FirstWorkspace } from '../../modules/workspaces/Workspaces'
import { useCurrentWorkspace, useSwitchWorkspace } from '../../core/workspace'
import type { Notification } from '../../../shared/schemas'

const GROUPS: { label: string; icon: LucideIcon; items: { label: string; to: string }[] }[] = [
  { label: 'Pipeline', icon: TrendingUp, items: [{ label: 'Leads', to: '/app/leads' }, { label: 'Pipeline', to: '/app/pipeline' }, { label: 'Quotes', to: '/app/quotes' }, { label: 'Documents', to: '/app/documents' }] },
  { label: 'Directory', icon: Contact, items: [{ label: 'Contacts', to: '/app/contacts' }] },
  { label: 'Productivity', icon: ListChecks, items: [{ label: 'Tasks', to: '/app/tasks' }, { label: 'Time tracking', to: '/app/time-tracking' }] },
  { label: 'Team hub', icon: MessageSquareText, items: [{ label: 'Wiki', to: '/app/wiki' }, { label: 'Notifications', to: '/app/notifications' }, { label: 'Comments', to: '/app/comments' }] },
  { label: 'Catalog', icon: Package, items: [{ label: 'Products', to: '/app/inventory' }, { label: 'Price books', to: '/app/price-books' }] },
]
/** The main areas of a workspace, right under the overview. */
const MAIN: { label: string; to: string; icon: LucideIcon }[] = [
  { label: 'Customers', to: '/app/customers', icon: Users },
  { label: 'Projects', to: '/app/projects', icon: Rocket },
  { label: 'Orders', to: '/app/orders', icon: ShoppingCart },
  { label: 'Sellers', to: '/app/sellers', icon: UserRound },
  { label: 'Finance', to: '/app/finance', icon: Banknote },
]
const TOP: { label: string; to: string; icon: LucideIcon }[] = [
  { label: 'Support', to: '/app/support', icon: LifeBuoy },
  { label: 'Automation', to: '/app/automation', icon: Workflow },
  { label: 'Analytics', to: '/app/analytics', icon: ChartColumn },
]
const WORKSPACE: { label: string; to: string; icon: LucideIcon }[] = [
  { label: 'Team', to: '/app/team', icon: Users },
  { label: 'Integrations', to: '/app/integrations', icon: Plug },
  { label: 'Import and export', to: '/app/data', icon: ArrowLeftRight },
  { label: 'Workspace settings', to: '/app/workspace', icon: Settings },
  { label: 'All workspaces', to: '/app/workspaces', icon: FolderKanban },
]

/** A link is active on its own path and on any page below it. */
export const isActive = (current: string, to: string) => current === to || current.startsWith(`${to}/`)
const slug = (to: string) => to.replace('/app/', '')

function Aside({ pathname, onNavigate }: { pathname: string; onNavigate: () => void }) {
  const me = useMe().data
  const qc = useQueryClient()
  const signOut = async () => {
    try {
      await api('POST', '/auth/logout', { from: 'menu.user' })
    } finally {
      setToken(null)
      qc.clear()
      // the demo ends on the landing (a development tab leaves the demo mode too)
      if (isDemo()) return void (leaveDemo(), location.assign('/'))
      location.assign('/app/login')
    }
  }
  const initials = (me?.name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
  return (
    <nav className="ui-sidebar" aria-label={tr('Main')} data-testid="sidebar">
      <div className="ui-sidebar-header">
        <Link to="/app" className="ui-brand" onClick={onNavigate}>
          <span className="ui-brand-mark" aria-hidden="true">A</span>
          AnvilCode CRM
        </Link>
      </div>
      <WorkspaceSwitcher />
      <div className="ui-sidebar-content">
        <div className="ui-sidebar-group">
          <p className="ui-sidebar-group-label">{tr('Workspace')}</p>
          <ul className="ui-sidebar-menu">
            <li>
              <Link to="/app" className="ui-sidebar-button" data-active={pathname === '/app' || pathname === '/app/'} data-testid="nav-overview" onClick={onNavigate}>
                <span className="ui-sidebar-icon"><LayoutDashboard size={18} /></span>
                <span className="ui-sidebar-label">{tr('Overview')}</span>
              </Link>
            </li>
            {MAIN.map((i) => (
              <li key={i.to}>
                <Link to={i.to} className="ui-sidebar-button" data-active={isActive(pathname, i.to)} data-testid={`nav-${slug(i.to)}`} onClick={onNavigate}>
                  <span className="ui-sidebar-icon"><i.icon size={18} /></span>
                  <span className="ui-sidebar-label">{tr(i.label)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="ui-sidebar-group">
          <p className="ui-sidebar-group-label">{tr('CRM')}</p>
          <ul className="ui-sidebar-menu">
            {GROUPS.map((g) => (
              <li key={g.label}>
                <details className="ui-sidebar-collapsible" open={g.items.some((i) => isActive(pathname, i.to)) || undefined} data-testid={`nav-group-${slug(g.items[0]!.to)}`}>
                  <summary className="ui-sidebar-button">
                    <span className="ui-sidebar-icon"><g.icon size={18} /></span>
                    <span className="ui-sidebar-label">{tr(g.label)}</span>
                    <span className="ui-sidebar-chevron"><ChevronRight size={16} /></span>
                  </summary>
                  <ul className="ui-sidebar-sub">
                    {g.items.map((i) => (
                      <li key={i.to}>
                        <Link to={i.to} className="ui-sidebar-sub-button" data-active={isActive(pathname, i.to)} data-testid={`nav-${slug(i.to)}`} onClick={onNavigate}>{tr(i.label)}</Link>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
            {TOP.map((i) => (
              <li key={i.to}>
                <Link to={i.to} className="ui-sidebar-button" data-active={isActive(pathname, i.to)} data-testid={`nav-${slug(i.to)}`} onClick={onNavigate}>
                  <span className="ui-sidebar-icon"><i.icon size={18} /></span>
                  <span className="ui-sidebar-label">{tr(i.label)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="ui-sidebar-group">
          <p className="ui-sidebar-group-label">{tr('Settings')}</p>
          <ul className="ui-sidebar-menu">
            {WORKSPACE.map((i) => (
              <li key={i.to}>
                <Link to={i.to} className="ui-sidebar-button" data-active={isActive(pathname, i.to)} data-testid={`nav-${slug(i.to)}`} onClick={onNavigate}>
                  <span className="ui-sidebar-icon"><i.icon size={18} /></span>
                  <span className="ui-sidebar-label">{tr(i.label)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="ui-sidebar-footer">
        <details className="ui-sidebar-account">
          <summary className="ui-sidebar-account-trigger" data-testid="account-menu">
            <span className="ui-sidebar-avatar">{initials}</span>
            <span className="ui-sidebar-account-text">
              <strong>{me?.name}</strong>
              <small>{me?.email}</small>
            </span>
          </summary>
          <div className="ui-sidebar-account-panel">
            <Link to="/app/account" data-testid="menu-account">{tr('Account')}</Link>
            {me?.can_manage && <a href="/app/admin" data-testid="menu-admin">{tr('Admin')}</a>}
            <button type="button" data-testid="menu-signout" onClick={signOut}>{tr('Sign out')}</button>
          </div>
        </details>
      </div>
    </nav>
  )
}

/** The current workspace and the others of the person: a select that switches the whole cabinet to another workspace. */
function WorkspaceSwitcher() {
  const { workspace, workspaces } = useCurrentWorkspace()
  const switchTo = useSwitchWorkspace()
  if (!workspace) return null
  return (
    <div className="crm-workspace-switch" data-testid="workspace-switch">
      <span className="crm-workspace-switch-mark" aria-hidden="true">{workspace.name.slice(0, 1).toUpperCase()}</span>
      <span className="crm-workspace-switch-text">
        <small>{workspace.organization?.name ?? tr('Workspace')}</small>
        <strong>{workspace.name}</strong>
      </span>
      <ChevronsUpDown size={14} className="crm-workspace-switch-chevron" aria-hidden="true" />
      <select aria-label={tr('Workspace')} data-testid="workspace-select" value={workspace.id} onChange={(e) => switchTo(e.target.value)}>
        {workspaces.map((p) => (
          <option key={p.id} value={p.id}>{p.organization ? `${p.name} · ${p.organization.name}` : p.name}</option>
        ))}
      </select>
    </div>
  )
}

/** The words of the breadcrumbs: the segment of the path as a text, an id as "Details". */
export function segmentLabel(segment: string): string {
  if (segment === 'inventory') return tr('Products')
  if (segment === 'workspace') return tr('Workspace settings')
  if (/^\d+$/.test(segment) || /^[a-z]+_\d+$/.test(segment) || (segment.length >= 16 && /\d/.test(segment))) return tr('Details')
  const text = segment.replace(/-/g, ' ')
  return tr(text.charAt(0).toUpperCase() + text.slice(1))
}

function Breadcrumbs({ pathname }: { pathname: string }) {
  const segments = pathname.replace(/^\/app\/?/, '').split('/').filter(Boolean)
  return (
    <nav className="ui-breadcrumb breadcrumb-trail" aria-label={tr('Breadcrumb')}>
      <ol className="ui-breadcrumb-list">
        <li className="ui-breadcrumb-item">
          {segments.length === 0 ? <span className="ui-breadcrumb-page">{tr('Overview')}</span> : <Link to="/app" className="ui-breadcrumb-link">{tr('Home')}</Link>}
        </li>
        {segments.map((s, i) => {
          const href = `/app/${segments.slice(0, i + 1).join('/')}`
          return (
            <li key={href} className="ui-breadcrumb-item">
              <span className="ui-breadcrumb-separator" aria-hidden="true"><ChevronRight size={14} /></span>
              {i === segments.length - 1 ? <span className="ui-breadcrumb-page">{segmentLabel(s)}</span> : <Link to={href} className="ui-breadcrumb-link">{segmentLabel(s)}</Link>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export function CabinetShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [open, setOpen] = useState(false)
  const me = useMe().data
  const current = useCurrentWorkspace()
  const hasWorkspace = !!current.workspace
  const inbox = useCrm<Notification[]>('/team-hub/notifications', undefined, { enabled: !!me && hasWorkspace, refetchInterval: 30_000 })
  const unread = inbox.data?.filter((n) => !n.read).length ?? 0
  useEffect(() => setOpen(false), [pathname])
  return (
    <div className="ui-shell crm-cabinet" data-sidebar={open ? 'open' : 'closed-desktop'} data-testid="shell" style={{ gridTemplateColumns: undefined }}>
      <aside className="ui-shell-aside"><Aside pathname={pathname} onNavigate={() => setOpen(false)} /></aside>
      <div className="ui-shell-scrim" onClick={() => setOpen(false)} />
      <div className="ui-shell-body">
        <header className="ui-shell-header">
          <button type="button" className="ui-button ui-button-ghost ui-button-icon crm-menu-trigger" aria-label={tr('Menu')} data-testid="menu-trigger" onClick={() => setOpen((v) => !v)}><Menu size={18} /></button>
          <div className="ui-shell-header-start"><Breadcrumbs pathname={pathname} /></div>
          <div className="ui-shell-header-actions">
            <LanguageSwitch />
            <ThemeToggle />
            <Link to="/app/notifications" className="ui-button ui-button-ghost ui-button-icon crm-bell" aria-label={tr('Notifications')} title={tr('Notifications')} data-testid="bell">
              <Bell size={18} />
              {unread > 0 && <span className="crm-bell-count" data-testid="bell-count">{unread}</span>}
            </Link>
            <span className="ui-avatar" title={me?.email}><span className="ui-avatar-fallback">{(me?.name ?? '?').slice(0, 1).toUpperCase()}</span></span>
          </div>
        </header>
        <main className="ui-shell-content" data-workspace={current.workspace?.id}>
          <DemoBanner />
          {current.pending ? null : hasWorkspace ? <Outlet key={current.workspace!.id} /> : <FirstWorkspace />}
        </main>
        <footer className="layout-footer">
          <span>AnvilCode CRM</span>
          <span><CircleHelp size={12} style={{ verticalAlign: '-2px' }} /> {tr('Rust · Postgres · React')}</span>
        </footer>
      </div>
    </div>
  )
}
