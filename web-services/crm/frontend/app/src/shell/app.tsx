/**
 * `createApp(modules)`: the router of the site built from the core pages and the routes of every module, the translations of every module, the query client.
 *   /            the public landing; /docs/custom the guide to a package of your own
 *   /app/demo    the demo: a workspace of the visitor's own with sample data
 *   /app/...     the cabinet of the customers (sign-in, the workspace, the pages of the modules)
 *   /app/admin   the admin of the installation (the shared @lab/admin, its own sign-in at /app/admin/login), with the admin pages of the modules
 */
import { addTranslations, type AnvilModule } from '@anvilcrm/web-sdk'
import { adminExtensionRoutes } from '@lab/admin'
import { adminRoutes } from '@lab/admin/routes'
import { ADMIN_RU } from '@lab/admin/ru'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'

import { ru } from '../ru.ts'
import { Login, Register } from './auth.tsx'
import { Cabinet } from './cabinet.tsx'
import { registerModuleAdmin } from './admin-pages.tsx'
import { ModulesStatus } from './admin-modules.tsx'
import { Dashboard } from './dashboard.tsx'
import { Demo } from './demo.tsx'
import { CustomPackageDocs } from '../site/docs-custom.tsx'
import { Landing } from '../site/landing.tsx'
import { SITE_RU } from '../site/ru.ts'
import { Appearance } from './appearance.tsx'
import { Members, Positions, Teams } from './members.tsx'
import { ModulesContext } from './modules-context.ts'

export function createApp(modules: AnvilModule[]) {
  addTranslations('ru', ADMIN_RU)
  addTranslations('ru', ru)
  addTranslations('ru', SITE_RU)
  for (const m of modules) {
    for (const [lang, dict] of Object.entries(m.translations ?? {})) {
      if (dict) addTranslations(lang, dict)
    }
  }
  // the core's own admin page: the modules of the build and their migrations (System > Modules)
  registerModuleAdmin({
    id: 'core',
    label: 'Core',
    admin: { group: 'System', icon: 'activity', pages: [{ path: 'modules', title: 'Modules', component: ModulesStatus, permission: 'system.modules.list' }] },
  })
  const ids = new Set<string>()
  for (const m of modules) {
    if (ids.has(m.id)) throw new Error(`module ${m.id} is listed twice`)
    if (m.id === 'admin') throw new Error('module id "admin" is the admin of the installation')
    ids.add(m.id)
    registerModuleAdmin(m)
  }

  const root = createRootRoute({ component: () => <Outlet /> })
  const landing = createRoute({ getParentRoute: () => root, path: '/', component: Landing })
  const login = createRoute({ getParentRoute: () => root, path: '/app/login', component: Login })
  const register = createRoute({ getParentRoute: () => root, path: '/app/register', component: Register })
  const demo = createRoute({ getParentRoute: () => root, path: '/app/demo', component: Demo })
  const docs = createRoute({ getParentRoute: () => root, path: '/docs/custom', component: CustomPackageDocs })
  // the frame of every page of the cabinet (a pathless layout, like `_cabinet` of the crm)
  const cabinet = createRoute({ getParentRoute: () => root, id: 'cabinet', component: Cabinet })
  const home = createRoute({ getParentRoute: () => cabinet, path: '/app', component: Dashboard })
  const members = createRoute({ getParentRoute: () => cabinet, path: '/app/members', component: Members })
  const teams = createRoute({ getParentRoute: () => cabinet, path: '/app/members/teams', component: Teams })
  const positions = createRoute({ getParentRoute: () => cabinet, path: '/app/members/positions', component: Positions })
  const appearance = createRoute({ getParentRoute: () => cabinet, path: '/app/appearance', component: Appearance })
  const moduleRoutes = modules.flatMap((m) =>
    (m.routes ?? []).map((r) => createRoute({ getParentRoute: () => cabinet, path: `/app/${r.path.replace(/^\//, '')}`, component: r.component })),
  )
  const settingsRoutes = modules.flatMap((m) =>
    (m.settings ?? []).map((p) => createRoute({ getParentRoute: () => cabinet, path: `/app/settings/${p.path.replace(/^\//, '')}`, component: p.component })),
  )
  const routeTree = root.addChildren([
    landing,
    login,
    register,
    demo,
    docs,
    ...adminRoutes(root),
    ...adminExtensionRoutes(root),
    cabinet.addChildren([home, members, teams, positions, appearance, ...moduleRoutes, ...settingsRoutes]),
  ])
  const router = createRouter({ routeTree, defaultPreload: 'intent' })

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: (count, err) => count < 2 && !(err instanceof Error && 'status' in err && Number(err.status) < 500), staleTime: 10_000, refetchOnWindowFocus: false },
    },
  })

  return function App() {
    return (
      <QueryClientProvider client={queryClient}>
        <ModulesContext.Provider value={modules}>
          <RouterProvider router={router} />
        </ModulesContext.Provider>
      </QueryClientProvider>
    )
  }
}
