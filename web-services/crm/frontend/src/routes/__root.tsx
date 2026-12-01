import { createRootRoute, Outlet } from '@tanstack/react-router'
import './../modules/admin/setup'
import './../modules/admin/crm'
import { Toasts } from '../components/ui/toast'
import { DevTools } from '../core/dev/DevTools'

export const Route = createRootRoute({
  component: () => (
    <>
      <Outlet />
      <Toasts />
      <DevTools />
    </>
  ),
})
