// Sidebar*, Breadcrumb*, Tabs: the shadcn sidebar anatomy (header, content with groups and collapsible menus, footer with the account menu), the breadcrumb trail
// and the tab strip, with the markup of `packages/ui_kit` (ui/sidebar.rs, ui/display.rs, ui/tabs.rs).
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react'
import { AdminIcon, cx } from './primitives.tsx'

/** A link that goes through the router (a plain click) and stays a real `<a href>` for the rest (a new tab, a copied address). */
export function AdminLink({ href, onClick, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const navigate = useNavigate()
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    const [to, search] = href.split('?')
    void navigate({ to: to as never, search: (search ? Object.fromEntries(new URLSearchParams(search)) : {}) as never })
  }
  return <a href={href} onClick={go} {...rest}>{children}</a>
}

export const Sidebar = ({ children }: { children: ReactNode }) => <aside className="ui-sidebar">{children}</aside>
export const SidebarHeader = ({ children }: { children: ReactNode }) => <div className="ui-sidebar-header">{children}</div>
export const SidebarContent = ({ children }: { children: ReactNode }) => <nav className="ui-sidebar-content" aria-label="Main">{children}</nav>
export const SidebarFooter = ({ children }: { children: ReactNode }) => <div className="ui-sidebar-footer">{children}</div>
export const SidebarGroup = ({ label, children }: { label?: string; children: ReactNode }) => (
  <div className="ui-sidebar-group">
    {label && <p className="ui-sidebar-group-label">{label}</p>}
    {children}
  </div>
)
export const SidebarMenu = ({ children }: { children: ReactNode }) => <ul className="ui-sidebar-menu">{children}</ul>
export const SidebarMenuItem = ({ children }: { children: ReactNode }) => <li className="ui-sidebar-menu-item">{children}</li>

function NavIcon({ name }: { name: string }) {
  return <span className="ui-sidebar-icon" aria-hidden="true"><AdminIcon name={name} size={20} /></span>
}

export function SidebarMenuButton({ href, label, icon, active }: { href: string; label: string; icon?: string; active?: boolean }) {
  return (
    <AdminLink className="ui-sidebar-button" href={href} data-active={!!active} aria-current={active ? 'page' : undefined}>
      {icon && <NavIcon name={icon} />}
      <span className="ui-sidebar-label">{label}</span>
    </AdminLink>
  )
}

/** A collapsible menu entry with nested links (a native `<details>`). */
const openGroups = new Map<string, boolean>() // every page mounts its own layout: the open state outlives the sidebar, so a group the person opened stays open on the next route

export function SidebarMenuSub({ label, icon, defaultOpen, children, ...rest }: { label: string; icon?: string; defaultOpen?: boolean; children: ReactNode; 'data-testid'?: string }) {
  const key = rest['data-testid'] ?? label
  const [open, setOpenState] = useState(() => !!defaultOpen || (openGroups.get(key) ?? false))
  const setOpen = (v: boolean) => { openGroups.set(key, v); setOpenState(v) }
  return (
    <details className="ui-sidebar-collapsible" open={open} onToggle={(e) => setOpen(e.currentTarget.open)} {...rest}>
      <summary className="ui-sidebar-button">
        {icon && <NavIcon name={icon} />}
        <span className="ui-sidebar-label">{label}</span>
        <span className="ui-sidebar-chevron" aria-hidden="true"><AdminIcon name="chevron-right" /></span>
      </summary>
      <ul className="ui-sidebar-sub">{children}</ul>
    </details>
  )
}

export function SidebarMenuSubButton({ href, label, active, ...rest }: { href: string; label: string; active?: boolean; 'data-testid'?: string }) {
  return (
    <li>
      <AdminLink className="ui-sidebar-sub-button" href={href} data-active={!!active} aria-current={active ? 'page' : undefined} {...rest}>{label}</AdminLink>
    </li>
  )
}

/** The account pinned to the bottom of the sidebar; `children` are the actions of the panel that opens above it. */
export function SidebarAccount({ name, email, initials, avatar, children }: { name: string; email: string; initials: string; avatar?: string | null; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: globalThis.MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <details className="ui-sidebar-account" ref={box} open={open} onToggle={(e) => setOpen(e.currentTarget.open)} data-testid="adm-account">
      <summary className="ui-sidebar-account-trigger" data-testid="adm-account-trigger">
        {avatar ? <img className="ui-avatar ui-sidebar-avatar" style={{ objectFit: 'cover' }} src={avatar} alt="" /> : <span className="ui-avatar ui-sidebar-avatar" aria-hidden="true">{initials}</span>}
        <span className="ui-sidebar-account-text">
          <strong>{name}</strong>
          <small>{email}</small>
        </span>
        <span className="ui-sidebar-chevron" aria-hidden="true"><AdminIcon name="chevrons-up-down" /></span>
      </summary>
      <div className="ui-sidebar-account-panel">{children(() => setOpen(false))}</div>
    </details>
  )
}

export const Breadcrumb = ({ children }: { children: ReactNode }) => <nav className="ui-breadcrumb" aria-label="Breadcrumb" data-testid="adm-breadcrumb">{children}</nav>
export const BreadcrumbList = ({ children }: { children: ReactNode }) => <ol className="ui-breadcrumb-list">{children}</ol>
export const BreadcrumbItem = ({ children }: { children: ReactNode }) => <li className="ui-breadcrumb-item">{children}</li>
export const BreadcrumbLink = ({ href, children }: { href: string; children: ReactNode }) => <AdminLink className="ui-breadcrumb-link" href={href}>{children}</AdminLink>
/** A step of the trail that is not a page (the menu group a page sits in): plain text. */
export const BreadcrumbText = ({ children }: { children: ReactNode }) => <span className="ui-breadcrumb-text">{children}</span>
export const BreadcrumbPage = ({ children }: { children: ReactNode }) => <span className="ui-breadcrumb-page" aria-current="page">{children}</span>
export const BreadcrumbSeparator = () => (
  <li className="ui-breadcrumb-separator ui-breadcrumb-separator-chevron" role="presentation" aria-hidden="true"><AdminIcon name="chevron-right" size={14} /></li>
)

/** Tab strip: `tabs` are `[value, label]`; render each panel with TabsContent. */
export function Tabs({ active, onChange, tabs, children }: { active: string; onChange: (v: string) => void; tabs: [string, string][]; children: ReactNode }) {
  return (
    <div className="ui-tabs">
      <div className="ui-tabs-list" role="tablist">
        {tabs.map(([value, label]) => (
          <button key={value} type="button" role="tab" className="ui-tabs-trigger" aria-selected={active === value} data-testid={`adm-tab-${value}`} onClick={() => onChange(value)}>{label}</button>
        ))}
      </div>
      {children}
    </div>
  )
}
export const TabsContent = ({ active, value, children }: { active: string; value: string; children: ReactNode }) => (
  <div className={cx('ui-tabs-content')} role="tabpanel" hidden={active !== value} data-testid={`adm-panel-${value}`}>{children}</div>
)
