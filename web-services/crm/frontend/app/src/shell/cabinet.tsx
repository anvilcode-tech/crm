/**
 * The frame of the cabinet (/app), the one of the crm cabinet: the sidebar (the brand, the workspace switcher, the areas of the workspace with the nav of every
 * active module in its own section, the settings, the account block at the bottom), the top bar (breadcrumbs, language, theme, the person), the page and the footer.
 * It loads the person, the workspaces, the current workspace with its permissions and the modules of the backend build, and gives them to every page through
 * `ShellContext`. A person without a workspace sees only the form of the first one.
 */
import {
  api,
  ApiError,
  Button,
  type CurrentWorkspace,
  ErrorText,
  Field,
  getWorkspaceId,
  Input,
  type Me,
  type NavIcon,
  type NavItem,
  setToken,
  setWorkspaceId,
  type Shell,
  ShellContext,
  tr,
  useNavigate,
  useQuery,
  useQueryClient,
  type WorkspaceRef,
} from '@anvilcrm/web-sdk'
import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import {
  Banknote,
  Building2,
  Calendar,
  ChartColumn,
  ChartLine,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  Contact,
  FileText,
  Handshake,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  Menu,
  Package,
  Palette,
  Puzzle,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Users,
} from 'lucide-react'
import { type FormEvent, useEffect, useMemo, useState } from 'react'

import { BrandMark, LanguageSwitch, ThemeToggle } from './chrome.tsx'
import { DemoBanner } from './demo.tsx'
import { useActiveModules } from './modules-context.ts'

interface MeAnswer {
  user: Me
  workspaces: WorkspaceRef[]
  can_admin: boolean
  /** a throwaway account of the demo (POST /api/demo) */
  demo?: boolean
}

interface ModuleInfo {
  id: string
  label: string
  version: string
}

const ICONS: Record<NavIcon, LucideIcon> = {
  contacts: Contact,
  companies: Building2,
  reports: ChartColumn,
  deals: Handshake,
  tasks: ListChecks,
  calendar: Calendar,
  documents: FileText,
  products: Package,
  orders: ShoppingCart,
  finance: Banknote,
  settings: Settings,
  chart: ChartLine,
  module: Puzzle,
}

/** A link is active on its own path and on any page below it. */
const isActive = (current: string, to: string) => current === to || current.startsWith(`${to}/`)
/** In a section whose entries nest (`/app/notes` and `/app/notes/pinned`), only the longest matching entry is active. */
const isExact = (items: { to: string }[], current: string, to: string) =>
  isActive(current, to) && !items.some((o) => o.to !== to && o.to.startsWith(`${to}/`) && isActive(current, o.to))
const slug = (to: string) => to.replace(/^\/app\/?/, '') || 'overview'

export function Cabinet() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [pathname])

  const me = useQuery({ queryKey: ['me'], queryFn: () => api<MeAnswer>('/me') })
  const backend = useQuery({ queryKey: ['modules'], queryFn: () => api<ModuleInfo[]>('/modules'), staleTime: Infinity })
  const [workspaceId, setWs] = useState<string | null>(getWorkspaceId())

  const workspaces = me.data?.workspaces ?? []
  // a saved workspace the person is no longer in falls back to the first one
  const known = workspaceId !== null && workspaces.some((w) => w.id === workspaceId)
  useEffect(() => {
    if (me.data && workspaceId !== null && !known) {
      setWorkspaceId(null)
      setWs(null)
    }
  }, [me.data, workspaceId, known])

  const current = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => api<CurrentWorkspace>('/workspace'),
    enabled: workspaces.length > 0 && (workspaceId === null || known),
  })

  const unauthorized = me.error instanceof ApiError && me.error.status === 401
  useEffect(() => {
    if (unauthorized) {
      setToken(null)
      void navigate({ to: '/app/login' })
    }
  }, [unauthorized, navigate])

  const active = useActiveModules(backend.data?.map((m) => m.id) ?? [])
  const shell = useMemo<Shell | null>(() => {
    if (!me.data || !current.data || !backend.data) return null
    return {
      user: me.data.user,
      workspaces: me.data.workspaces,
      workspace: current.data,
      canAdmin: me.data.can_admin,
      backendModules: backend.data.map((m) => m.id),
      extensions: active.flatMap((m) => (m.extends ?? []).map((e) => ({ ...e, module: m.id }))),
      switchWorkspace: (id: string) => {
        setWorkspaceId(id)
        setWs(id)
        qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'modules' })
        void navigate({ to: '/app' })
      },
    }
  }, [me.data, current.data, backend.data, active, qc, navigate])

  if (unauthorized) return null
  const error = me.error ?? backend.error ?? current.error
  const noWorkspace = !!me.data && workspaces.length === 0

  return (
    <div className="ui-shell ac-cabinet" data-sidebar={open ? 'open' : 'closed-desktop'} data-testid="shell">
      <ShellContext.Provider value={shell}>
        <aside className="ui-shell-aside">
          <Aside me={me.data} shell={shell} pathname={pathname} onNavigate={() => setOpen(false)} />
        </aside>
        <div className="ui-shell-scrim" onClick={() => setOpen(false)} />
        <div className="ui-shell-body">
          <header className="ui-shell-header">
            <button type="button" className="ui-button ui-button-ghost ui-button-icon ac-menu-trigger" aria-label={tr('Menu')} data-testid="menu-trigger" onClick={() => setOpen((v) => !v)}>
              <Menu size={18} />
            </button>
            <div className="ui-shell-header-start">
              <Breadcrumbs pathname={pathname} />
            </div>
            <div className="ui-shell-header-actions">
              <LanguageSwitch />
              <ThemeToggle />
              <span className="ui-avatar" title={me.data?.user.email}>
                <span className="ui-avatar-fallback">{initials(me.data?.user.name).slice(0, 1)}</span>
              </span>
            </div>
          </header>
          {me.data?.demo && <DemoBanner />}
          <main className="ui-shell-content" data-workspace={shell?.workspace.id}>
            {error ? <ErrorText error={error} /> : noWorkspace ? <FirstWorkspace /> : shell ? <Outlet key={shell.workspace.id} /> : <p className="ac-muted">{tr('Loading...')}</p>}
          </main>
          <footer className="ac-footer">
            <span>AnvilCRM</span>
            <span>
              <CircleHelp size={12} style={{ verticalAlign: '-2px' }} /> {tr('Rust · Postgres · React')}
            </span>
          </footer>
        </div>
      </ShellContext.Provider>
    </div>
  )
}

const initials = (name?: string) =>
  (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

function NavLink({ to, label, icon: Icon, active, onNavigate, module }: { to: string; label: string; icon: LucideIcon; active: boolean; onNavigate: () => void; module?: string }) {
  return (
    <li>
      <Link to={to} className="ui-sidebar-button" data-active={active} data-testid={`nav-${slug(to)}`} data-module={module} onClick={onNavigate}>
        <span className="ui-sidebar-icon">
          <Icon size={18} />
        </span>
        <span className="ui-sidebar-label">{label}</span>
      </Link>
    </li>
  )
}

function Aside({ me, shell, pathname, onNavigate }: { me?: MeAnswer; shell: Shell | null; pathname: string; onNavigate: () => void }) {
  const qc = useQueryClient()
  const modules = useActiveModules(shell?.backendModules ?? [])
  const can = (p?: string) => !p || !!shell?.workspace.permissions.includes(p)
  const signOut = async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } finally {
      setToken(null)
      qc.clear()
      location.assign('/app/login')
    }
  }
  // one section per module (modules with the same `section` share one), in the order of the modules; a section without a visible entry is not drawn
  const sections: { label: string; items: (NavItem & { module: string })[] }[] = []
  for (const m of modules) {
    const label = m.section ?? m.label
    let section = sections.find((x) => x.label === label)
    if (!section) sections.push((section = { label, items: [] }))
    section.items.push(...(m.nav ?? []).filter((n) => can(n.permission)).map((n) => ({ ...n, module: m.id })))
  }
  // the settings pages of the active modules, after the core's own
  const settings = modules.flatMap((m) => (m.settings ?? []).filter((p) => can(p.permission)).map((p) => ({ ...p, to: `/app/settings/${p.path}`, module: m.id })))
  return (
    <nav className="ui-sidebar" aria-label={tr('Main')} data-testid="sidebar">
      <div className="ui-sidebar-header">
        <Link to="/app" className="ui-brand" onClick={onNavigate}>
          <BrandMark />
          AnvilCRM
        </Link>
      </div>
      {shell && <WorkspaceSwitcher shell={shell} />}
      <div className="ui-sidebar-content">
        {shell && (
          <>
            <div className="ui-sidebar-group">
              <p className="ui-sidebar-group-label">{tr('Workspace')}</p>
              <ul className="ui-sidebar-menu">
                <NavLink to="/app" label={tr('Overview')} icon={LayoutDashboard} active={pathname === '/app' || pathname === '/app/'} onNavigate={onNavigate} />
                {can('core.members.view') && <NavLink to="/app/members" label={tr('Members')} icon={Users} active={isActive(pathname, '/app/members')} onNavigate={onNavigate} />}
              </ul>
            </div>
            {sections
              .filter((x) => x.items.length > 0)
              .map((x) => (
                <div key={x.label} className="ui-sidebar-group" data-testid="nav-section" data-section={x.label}>
                  <p className="ui-sidebar-group-label">{tr(x.label)}</p>
                  <ul className="ui-sidebar-menu">
                    {x.items.map((n) => (
                      <NavLink key={`${n.module}:${n.to}`} to={n.to} label={tr(n.label)} icon={ICONS[n.icon ?? 'module']} active={isExact(x.items, pathname, n.to)} onNavigate={onNavigate} module={n.module} />
                    ))}
                  </ul>
                </div>
              ))}
          </>
        )}
        <div className="ui-sidebar-group">
          <p className="ui-sidebar-group-label">{tr('Settings')}</p>
          <ul className="ui-sidebar-menu">
            <NavLink to="/app/appearance" label={tr('Appearance')} icon={Palette} active={isActive(pathname, '/app/appearance')} onNavigate={onNavigate} />
            {settings.map((p) => (
              <NavLink key={p.to} to={p.to} label={tr(p.label)} icon={Settings} active={isActive(pathname, p.to)} onNavigate={onNavigate} module={p.module} />
            ))}
          </ul>
        </div>
      </div>
      <div className="ui-sidebar-footer">
        <details className="ui-sidebar-account">
          <summary className="ui-sidebar-account-trigger" data-testid="account-menu">
            <span className="ui-sidebar-avatar">{initials(me?.user.name)}</span>
            <span className="ui-sidebar-account-text">
              <strong>{me?.user.name}</strong>
              <small>{me?.user.email}</small>
            </span>
            <ChevronsUpDown size={14} className="ac-account-chevron" aria-hidden="true" />
          </summary>
          <div className="ui-sidebar-account-panel">
            {shell && <span className="ac-account-role">{tr('Role in {workspace}: {role}', { workspace: shell.workspace.name, role: tr(shell.workspace.role) })}</span>}
            {me?.can_admin && (
              <a href="/app/admin" data-testid="menu-admin">
                <ShieldCheck size={14} style={{ verticalAlign: '-2px' }} /> {tr('Admin')}
              </a>
            )}
            <button type="button" data-testid="menu-signout" onClick={() => void signOut()}>
              {tr('Sign out')}
            </button>
          </div>
        </details>
      </div>
    </nav>
  )
}

/** The current workspace and the others of the person: a select that switches the whole cabinet to another workspace. */
function WorkspaceSwitcher({ shell }: { shell: Shell }) {
  const { workspace, workspaces } = shell
  return (
    <div className="ac-workspace-switch" data-testid="workspace-switch">
      <span className="ac-workspace-switch-mark" aria-hidden="true">
        {workspace.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="ac-workspace-switch-text">
        <small>{tr(workspace.role)}</small>
        <strong>{workspace.name}</strong>
      </span>
      <ChevronsUpDown size={14} className="ac-workspace-switch-chevron" aria-hidden="true" />
      <select aria-label={tr('Workspace')} data-testid="workspace-switcher" value={workspace.id} onChange={(e) => shell.switchWorkspace(e.target.value)}>
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </div>
  )
}

/** The words of the breadcrumbs: the segment of the path as a text, an id as "Details". */
function segmentLabel(segment: string): string {
  if (/^[0-9a-f-]{16,}$/.test(segment)) return tr('Details')
  const text = segment.replace(/-/g, ' ')
  return tr(text.charAt(0).toUpperCase() + text.slice(1))
}

function Breadcrumbs({ pathname }: { pathname: string }) {
  const segments = pathname.replace(/^\/app\/?/, '').split('/').filter(Boolean)
  return (
    <nav className="ui-breadcrumb" aria-label={tr('Breadcrumb')}>
      <ol className="ui-breadcrumb-list">
        <li className="ui-breadcrumb-item">
          {segments.length === 0 ? (
            <span className="ui-breadcrumb-page">{tr('Overview')}</span>
          ) : (
            <Link to="/app" className="ui-breadcrumb-link">
              {tr('Home')}
            </Link>
          )}
        </li>
        {segments.map((s, i) => {
          const href = `/app/${segments.slice(0, i + 1).join('/')}`
          return (
            <li key={href} className="ui-breadcrumb-item">
              <span className="ui-breadcrumb-separator" aria-hidden="true">
                <ChevronRight size={14} />
              </span>
              {i === segments.length - 1 ? (
                <span className="ui-breadcrumb-page">{segmentLabel(s)}</span>
              ) : (
                <Link to={href} className="ui-breadcrumb-link">
                  {segmentLabel(s)}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function FirstWorkspace() {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [error, setError] = useState<unknown>(null)
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      const ws = await api<WorkspaceRef>('/workspaces', { body: { name } })
      setWorkspaceId(ws.id)
      await qc.invalidateQueries()
    } catch (err) {
      setError(err)
    }
  }
  return (
    <div className="ac-first-workspace">
      <span className="ac-first-workspace-mark" aria-hidden="true">
        <Puzzle size={26} />
      </span>
      <h1>{tr('Create your workspace')}</h1>
      <p>{tr('Everything you add lives in a workspace. Invite your team to it later.')}</p>
      <form className="ui-card ac-first-workspace-card ac-form" onSubmit={(e) => void onSubmit(e)} data-testid="first-workspace">
        <Field label={tr('Name')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <ErrorText error={error} />
        <Button type="submit">{tr('Create workspace')}</Button>
      </form>
    </div>
  )
}
