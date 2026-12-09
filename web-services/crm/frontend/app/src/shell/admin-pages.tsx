/**
 * The admin pages of the modules (`admin` of `defineModule`): each module becomes one extension of the shared admin (`defineAdminExtension`), with its menu group
 * and its routes at `/app/admin/<path>`, every page in the admin's frame (`AdminPage`: the sign-in gate, the sidebar, the breadcrumbs, "No access" without the
 * permission). The pages of a module whose backend module is not in the build are still routed; their API answers 404 and only the role `admin` sees the menu
 * entry (nobody else can hold a permission that was never written).
 */
import { type AnvilModule, tr } from '@anvilcrm/web-sdk'
import { AdminPage, defineAdminExtension } from '@lab/admin'
import { type AnyRoute, createRoute } from '@tanstack/react-router'

export function registerModuleAdmin(m: AnvilModule) {
  const admin = m.admin
  if (!admin?.pages.length) return
  const href = (path: string) => `/app/admin/${path.replace(/^\//, '')}`
  defineAdminExtension({
    name: `module:${m.id}`,
    nav: [
      {
        label: admin.group ?? m.label,
        icon: admin.icon ?? 'book-open',
        items: admin.pages.filter((p) => p.nav !== false).map((p) => ({ label: p.title, href: href(p.path), permission: p.permission })),
      },
    ],
    routes: (root: AnyRoute) =>
      admin.pages.map((p) => {
        const Content = p.component
        return createRoute({
          getParentRoute: () => root,
          path: href(p.path),
          component: () => (
            <AdminPage title={tr(p.title)} permission={p.permission}>
              <div className="ac-admin-page" data-module={m.id}>
                <Content />
              </div>
            </AdminPage>
          ),
        })
      }),
  })
}
