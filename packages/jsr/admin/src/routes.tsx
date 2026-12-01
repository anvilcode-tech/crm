// The routes of the core admin pages. A service calls `adminRoutes(root)` and puts the result into its route tree next to its own admin routes
// (`root.addChildren([..., ...adminRoutes(root), adminModeration])`). The paths are the ones of the real admin (`/app/admin...`).
import { createRoute, type AnyRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { AdminLogin } from './pages/Login.tsx'
import { AdminPermissionPage, AdminPermissions } from './pages/Permissions.tsx'
import { AdminProfile } from './pages/Profile.tsx'
import { AdminRolePage, AdminRoles } from './pages/Roles.tsx'
import { AdminSessions } from './pages/Sessions.tsx'
import { AdminTaskPage, AdminTasks } from './pages/Tasks.tsx'
import { AdminUserPage, AdminUsers } from './pages/Users.tsx'

/** Written out route by route (not in a loop), so the route tree of the service keeps its exact types (typed links and search). */
export function adminRoutes<TRoot extends AnyRoute>(root: TRoot) {
  const getParentRoute = () => root
  return [
    createRoute({ getParentRoute, path: '/app/admin/login', component: AdminLogin }),
    createRoute({ getParentRoute, path: '/app/admin', component: AdminUsers }),
    createRoute({ getParentRoute, path: '/app/admin/roles', component: AdminRoles }),
    createRoute({ getParentRoute, path: '/app/admin/permissions', component: AdminPermissions }),
    createRoute({ getParentRoute, path: '/app/admin/sessions', component: AdminSessions }),
    createRoute({ getParentRoute, path: '/app/admin/tasks', validateSearch: z.object({ tab: z.enum(['run', 'all']).optional() }), component: AdminTasks }),
    createRoute({ getParentRoute, path: '/app/admin/profile', component: AdminProfile }),
    // create and edit are pages of their own (the design rule of the admin): `<list>/new` and `<list>/<id>/edit`
    createRoute({ getParentRoute, path: '/app/admin/users/new', component: () => <AdminUserPage mode="new" /> }),
    createRoute({ getParentRoute, path: '/app/admin/users/$id/edit', component: () => <AdminUserPage mode="edit" /> }),
    createRoute({ getParentRoute, path: '/app/admin/roles/new', component: () => <AdminRolePage mode="new" /> }),
    createRoute({ getParentRoute, path: '/app/admin/roles/$id/edit', component: () => <AdminRolePage mode="edit" /> }),
    createRoute({ getParentRoute, path: '/app/admin/permissions/new', component: () => <AdminPermissionPage mode="new" /> }),
    createRoute({ getParentRoute, path: '/app/admin/permissions/$id/edit', component: () => <AdminPermissionPage mode="edit" /> }),
    createRoute({ getParentRoute, path: '/app/admin/tasks/new', component: () => <AdminTaskPage mode="new" /> }),
    createRoute({ getParentRoute, path: '/app/admin/tasks/$id/edit', component: () => <AdminTaskPage mode="edit" /> }),
  ] as const
}
