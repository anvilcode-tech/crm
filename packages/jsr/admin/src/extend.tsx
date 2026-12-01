// How a service extends the shared admin without copying a core file: ONE registration object per service (`defineAdminExtension`).
//
//   defineAdminExtension({
//     name: 'teamfind',
//     nav: [{ label: 'Trust and safety', icon: 'flag', items: [{ label: 'Moderation', href: '/app/admin/moderation', permission: 'teamfind.moderation.list' }] }],
//     routes: (root) => [createRoute({ getParentRoute: () => root, path: '/app/admin/moderation', component: Moderation })],   // code-based route trees
//     pages: { users: ({ Core }) => <><Banner /><Core /></> },                                                                  // wrap or replace a core page
//     slots: { 'shell.actions': HelpButton, 'users.toolbar': ExportUsers },                                                      // add a component to a place of a core page
//   })
//
// Registering twice under the same `name` replaces the first registration (hot reload safe). Call it once at the start of the app, before the first admin page renders
// (the `src/modules/admin/<service>.ts` file, imported by main.tsx), exactly like `configureAdmin`.
import { createElement, Fragment, type ComponentType, type ReactNode } from 'react'
import type { AnyRoute } from '@tanstack/react-router'
import type { AdminNavGroup } from './nav.ts'

/** The core pages a service may replace or wrap (the route files and `adminRoutes` render them through `overridable`). */
export type AdminPageName = 'login' | 'users' | 'roles' | 'permissions' | 'sessions' | 'tasks' | 'profile'

/** A replacement of a core page: it gets the original as `Core`, so it can wrap it (`<><Banner /><Core /></>`) or ignore it. */
export type AdminPageOverride = ComponentType<{ Core: ComponentType }>

/** The places of the core pages that take components, with the props each one passes. */
export interface AdminSlots {
  /** the top bar, next to the language and the theme */
  'shell.actions': Record<never, never>
  /** the sidebar, between the menu and the "Back to the app" link */
  'shell.sidebar': Record<never, never>
  /** above the content of every `AdminPage` */
  'page.before': { title: string }
  /** below the content of every `AdminPage` */
  'page.after': { title: string }
  /** the buttons of the Users page header, next to "Create user" */
  'users.toolbar': Record<never, never>
}
export type AdminSlotName = keyof AdminSlots

export interface AdminExtension {
  /** who registers it (`teamfind`): a second registration with the same name replaces the first */
  name: string
  /** menu groups, shown between the core groups and the footer; a group with the label of an existing group (also `Access`, `System`) adds its items to it */
  nav?: AdminNavGroup[]
  /** routes of a code-based route tree: `adminExtensionRoutes(root)` collects them (an app with file-based routes just adds route files instead) */
  routes?: (root: AnyRoute) => AnyRoute[]
  /** replaces or wraps core pages */
  pages?: Partial<Record<AdminPageName, AdminPageOverride>>
  /** components for the slots of the core pages */
  slots?: { [K in AdminSlotName]?: ComponentType<AdminSlots[K]> }
}

const extensions = new Map<string, AdminExtension>()
const listeners = new Set<() => void>()
let version = 0

/** Registers (or replaces) the extension of a service. */
export function defineAdminExtension(ext: AdminExtension): AdminExtension {
  extensions.set(ext.name, ext)
  version++
  listeners.forEach((l) => l())
  return ext
}

/** Removes an extension (tests, hot reload of a module). */
export function removeAdminExtension(name: string) {
  if (extensions.delete(name)) {
    version++
    listeners.forEach((l) => l())
  }
}

export const adminExtensions = (): AdminExtension[] => [...extensions.values()]
/** For `useSyncExternalStore`: a component that reads the registry renders again when an extension is added. */
export const subscribeExtensions = (cb: () => void) => (listeners.add(cb), () => void listeners.delete(cb))
export const extensionsVersion = () => version

/** The menu groups of all extensions, in registration order (a group of the same label in two extensions is one group). */
export function extensionNav(): AdminNavGroup[] {
  return mergeNav(adminExtensions().flatMap((e) => e.nav ?? []))
}

/** Joins the groups that have the same label: the items of the later ones follow the items of the first. */
export function mergeNav(groups: AdminNavGroup[]): AdminNavGroup[] {
  const out: AdminNavGroup[] = []
  for (const g of groups) {
    const same = out.find((o) => o.label === g.label)
    if (same) same.items = [...same.items, ...g.items.filter((i) => !same.items.some((s) => s.href === i.href))]
    else out.push({ ...g, items: [...g.items] })
  }
  return out
}

/** The routes of every extension: put them next to `adminRoutes(root)` in the route tree (`root.addChildren([...adminRoutes(root), ...adminExtensionRoutes(root)])`). */
export function adminExtensionRoutes(root: AnyRoute): AnyRoute[] {
  return adminExtensions().flatMap((e) => e.routes?.(root) ?? [])
}

/** Makes a core page replaceable: the page is drawn by the last extension that has an override for `name`, else by `Impl`. */
export function overridable(name: AdminPageName, Impl: ComponentType): () => ReactNode {
  const Page = () => {
    const over = [...extensions.values()].map((e) => e.pages?.[name]).filter((o): o is AdminPageOverride => !!o).at(-1)
    return over ? createElement(over, { Core: Impl }) : createElement(Impl)
  }
  Page.displayName = `Admin(${name})`
  return Page
}

/** Draws the components that extensions put into a slot (nothing when none did). */
export function AdminSlot<K extends AdminSlotName>({ name, ...props }: { name: K } & AdminSlots[K]): ReactNode {
  const parts = [...extensions.values()].flatMap((e) => {
    const C = e.slots?.[name] as ComponentType<AdminSlots[K]> | undefined
    return C ? [{ key: e.name, C }] : []
  })
  if (!parts.length) return null
  return createElement(Fragment, null, ...parts.map(({ key, C }) => createElement(C, { ...(props as unknown as AdminSlots[K]), key })))
}
