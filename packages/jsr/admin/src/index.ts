// The public face of the shared admin: what a service imports (`@lab/admin`). Components and helpers for a service's own pages are imported by path
// (`@lab/admin/ui/primitives`, `@lab/admin/pages/shared`, ...).
export { configureAdmin, type AdminHost, type AdminLang } from './host.ts'
export { adminRoutes } from './routes.tsx'
export { extendAdminNav, type AdminNavGroup, type AdminNavItem } from './nav.ts'
export {
  defineAdminExtension, removeAdminExtension, adminExtensionRoutes, overridable, AdminSlot,
  type AdminExtension, type AdminPageName, type AdminPageOverride, type AdminSlotName, type AdminSlots,
} from './extend.tsx'
export { AdminPage, AdminLayout, type AdminTrail } from './layout.tsx'
export { adminApi, canManage, usePermissions } from './api.ts'
