// The menu of the admin. The core groups (Access, System) are the same in every service and are written in layout.tsx; a service adds its own groups with
// `extendAdminNav([...])`, exactly like `extend_admin_nav` of packages/admin_ui (the groups are shown between the core ones and the footer).
// The labels are English keys: they are translated when the menu is drawn, so a language switch re-labels it.

import { extensionNav, mergeNav } from './extend.tsx'

export interface AdminNavItem {
  label: string
  /** the full path, e.g. `/app/admin/moderation` */
  href: string
  /** the permission that opens the page (`teamfind.moderation.list`): without it the item is not drawn. No permission: every person of the admin sees it. */
  permission?: string
}
export interface AdminNavGroup {
  label: string
  /** an icon of src/admin/ui/icons.ts */
  icon: string
  items: AdminNavItem[]
}

let extra: AdminNavGroup[] = []

/** Adds menu groups for a service's own admin pages. Call once when the app starts, before the first admin page renders. */
export function extendAdminNav(groups: AdminNavGroup[]) {
  extra = groups
}
/** Every extra group: the ones of `extendAdminNav` and the ones of the extensions (`defineAdminExtension({ nav })`), merged by label. */
export const extraNav = (): AdminNavGroup[] => mergeNav([...extra, ...extensionNav()])
