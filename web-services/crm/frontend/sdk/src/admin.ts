/** For the admin pages of a module: what the signed-in person may do in the admin of the installation (`GET /api/admin/me`). */
import { useQuery } from '@tanstack/react-query'

import { api, getToken } from './api.ts'

interface AdminMe {
  roles: string[]
  permissions: string[]
}

/**
 * Whether the person has an admin permission (`contacts.workspaces.list`); the role `admin` has every one. `false` while it loads. It only decides what to
 * draw: the module's API checks the permission anyway (the `Admin` extractor).
 */
export function useAdminCan(permission: string): boolean {
  const token = getToken()
  const me = useQuery({ queryKey: ['admin', 'me', token], enabled: !!token, queryFn: () => api<AdminMe>('/admin/me') }).data
  return !!me && (me.roles.includes('admin') || me.permissions.includes(permission))
}
