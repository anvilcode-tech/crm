import type { ReactNode } from 'react'

import type { Dict } from './i18n.ts'

/** A page or a widget: a function component without props. */
export type ModuleComponent = () => ReactNode

/** A page of a module, under the cabinet at `/app`: `contacts` is `/app/contacts`, `contacts/$id` is `/app/contacts/$id` (TanStack Router path syntax). */
export interface RouteSpec {
  path: string
  component: ModuleComponent
}

/** The icons a sidebar entry may take (the shell draws them, so a module needs no icon library). */
export type NavIcon = 'contacts' | 'companies' | 'reports' | 'deals' | 'tasks' | 'calendar' | 'documents' | 'products' | 'orders' | 'finance' | 'settings' | 'chart' | 'module'

/** An entry of the module's own sidebar section. `to` is the full path (`/app/contacts`); `label` is the English text (the key of the translations). */
export interface NavItem {
  to: string
  label: string
  icon?: NavIcon
  /** shown only to roles with this permission */
  permission?: string
}

/** A block of the dashboard. */
export interface Widget {
  id: string
  component: ModuleComponent
  permission?: string
}

/** A page of the admin of the installation: `/app/admin/<path>`, drawn in the frame of the shared admin (its sidebar, breadcrumbs and sign-in gate). */
export interface AdminPageSpec {
  /** under the admin: `contacts` is `/app/admin/contacts` (TanStack Router path syntax, `contacts/$id` works) */
  path: string
  /** the English title (the key of the translations): the breadcrumbs, the menu item */
  title: string
  component: ModuleComponent
  /** the admin permission that opens the page (`contacts.workspaces.list`, one of the module's `admin_permissions`): without it the page says "No access" and the menu hides it */
  permission?: string
  /** listed in the admin menu (default true); a detail page sets false */
  nav?: boolean
}

/** What a module adds to the admin of the installation (/app/admin). */
export interface AdminSpec {
  /** the menu group (an English label); default the module's `label`. The label of an existing group (`Access`, `System`, another module's) adds the pages to it */
  group?: string
  /** an icon of the shared admin (`packages/jsr/admin/src/ui/icons.ts`: `users`, `activity`, `book-open`, `flag`, `mail`, `bell`, ...); default `book-open` */
  icon?: string
  pages: AdminPageSpec[]
}

/** A page of the workspace's settings: `/app/settings/<path>`, listed in the Settings section of the sidebar (the stages of the deals pipeline). */
export interface SettingsPageSpec {
  /** under `/app/settings`: `deal-stages` */
  path: string
  /** the English label of the sidebar entry and the page (the key of the translations) */
  label: string
  component: ModuleComponent
  /** shown only to roles with this permission */
  permission?: string
}

/** What a component in a place of a record page gets: the record it is drawn on. */
export interface RecordProps {
  /** a kind of the record registry: `contacts.company` */
  kind: string
  id: string
}

export type RecordComponent = (props: RecordProps) => ReactNode

/**
 * Which records a place-filler is for: a list of kinds, or `'*'` for every kind except the module's own (tasks adds a Tasks tab to every record but a task).
 */
export type KindFilter = string[] | '*'

/**
 * A component a module puts into a named place of another module's page, so that the page shows it because the module is on, without knowing the module:
 * - `record.tabs`: a tab of a record page next to the page's own content (the tasks of a company);
 * - `record.sidebar`: a card beside the page's own content (what a client owes);
 * - `record.actions`: a button in the header of a record page (New invoice).
 * A record page draws them with `RecordView` and `RecordActions`.
 */
export type Extension =
  | { place: 'record.tabs'; id: string; kinds: KindFilter; label: string; component: RecordComponent; permission?: string }
  | { place: 'record.sidebar'; id: string; kinds: KindFilter; component: RecordComponent; permission?: string }
  | { place: 'record.actions'; id: string; kinds: KindFilter; component: RecordComponent; permission?: string }

export type ExtensionPlace = Extension['place']

export interface AnvilModule {
  id: string
  label: string
  /** the backend module this UI needs (`/api/modules`); without it in the build the UI is hidden. Defaults to `id`, `null` for a UI-only module. */
  backend?: string | null
  /**
   * The label of the module's own section of the sidebar (English, the key of the translations); default `label`. Every module gets its own section under the
   * Workspace section of the core, with the entries of `nav` in it, so a package never mixes its entries with the core's or another vendor's.
   * Two modules with the same `section` share it (a vendor's add-ons can join its main package this way).
   */
  section?: string
  /** the entries of the module's sidebar section (its sub-items) */
  nav?: NavItem[]
  routes?: RouteSpec[]
  widgets?: Widget[]
  /** what the module puts into the places of other modules' pages (record tabs, sidebar cards, actions) */
  extends?: Extension[]
  /** pages of the workspace's settings (Settings section of the sidebar) */
  settings?: SettingsPageSpec[]
  /** pages of the admin of the installation; their API routes check the module's admin permissions with the `Admin` extractor of anvilcrm-sdk */
  admin?: AdminSpec
  /** `{ ru: { 'Contacts': '...' } }`: English text -> translation */
  translations?: Partial<Record<string, Dict>>
}

/** Identity function that checks the shape of a module. */
export function defineModule(module: AnvilModule): AnvilModule {
  return module
}
