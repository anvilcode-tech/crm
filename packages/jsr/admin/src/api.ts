// The admin talks to /api/admin/* only through here (the same `api()` of the cabinet: one fetch, the bearer token of the cabinet). The token is the one of the
// cabinet (`getToken` / `setToken`), so signing in at /app/login lets the same person into /app/admin. The types are the JSON of packages/admin_api.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { api, getToken, isApiError, setToken, tr } from './host.ts'

export interface AdminUser {
  id: string
  email: string
  is_email_verified: boolean
  profile: { name?: string; avatar_url?: string | null }
  created_at: string
}
export interface Role { id: string; name: string }
export interface UserDetail extends AdminUser { roles: Role[] }
/** A permission is `module.model.action` (`auth.users.list`); `built_in` ones are registered by the code and cannot be renamed or deleted. */
export interface PermissionRef { id: string; name: string; module: string; model: string; action: string; built_in: boolean }
export interface RoleDetail { id: string; name: string; permissions: PermissionRef[]; user_count: number }
export interface PermissionView extends PermissionRef { roles: string[] }
/** `GET /admin/access`: ALL roles (with the names of their permissions) and ALL permissions, for the pickers and for working out what a person may do. */
export interface AccessCatalog { roles: { id: string; name: string; superuser: boolean; permissions: string[] }[]; permissions: PermissionRef[] }
export interface SessionView { id: string; user_id: string; user_email: string; started_at: string; last_active: string; expires_at: string; device: string; ip: string }
export interface Me { user: AdminUser; session_id: string; roles: string[]; permissions: string[] }
export type Schedule = { type: 'interval'; value: number } | { type: 'cron'; value: string } | { type: 'delay'; value: number }
export type TaskStatus = 'pending' | 'in progress' | 'paused' | 'completed' | 'cancelled' | 'failed'
export interface Task {
  id: string
  name: string
  description: string
  handler: string
  payload: unknown
  steps: { name: string; done: boolean }[]
  progress: number
  status: TaskStatus
  schedule: Schedule | null
  next_run_at: string | null
  started_at: string | null
  completed_at: string | null
  error: string | null
  runs: number
  updated_at: string
  created_at: string
}
export interface Action { name: string; title: string; category: string; description: string; confirm: string; dangerous: boolean; disabled: string | null; task_id: string | null; status: TaskStatus | null; runs: number; completed_at: string | null; error: string | null }
export interface HandlerInfo { name: string; description: string; category: string; disabled?: string | null }
/** The event the in-page backend sends when a task changes (server/admin-tasks.ts): the counterpart of the realtime websocket of the real admin. */
export const TASK_EVENT = 'lab-admin-task'
export type TaskEvent = { type: 'task'; task: Task } | { type: 'deleted'; id: string }

// --- the session ----------------------------------------------------------------------------------------------------------------------------
const SESSION_EVENT = 'lab-admin-session'
/** Drops the token (a 401, a sign out): every admin page notices at once and goes to the sign-in. */
export function dropSession() {
  setToken(null)
  window.dispatchEvent(new Event(SESSION_EVENT))
}
export const useToken = () => useSyncExternalStore((cb) => (window.addEventListener(SESSION_EVENT, cb), window.addEventListener('storage', cb), () => (window.removeEventListener(SESSION_EVENT, cb), window.removeEventListener('storage', cb))), getToken)

/** Server messages are terse: the common ones as friendly sentences (the `translate` of the real admin). */
function translate(msg: string): string {
  if (msg === 'invalid email or password') return tr('Wrong email or password.')
  if (msg === 'invalid email') return tr('Enter a valid email address.')
  if (msg === 'password must be at least 8 characters') return tr('The password must be at least 8 characters.')
  if (msg === 'you cannot delete your own account') return tr('You cannot delete your own account.')
  if (msg === 'you cannot remove the `admin` role from yourself') return tr('You cannot remove the admin role from yourself.')
  if (msg.startsWith('already exists')) return tr('This record already exists.')
  if (msg.startsWith('not found')) return tr('Record not found (it may have been deleted already).')
  return tr(msg) // a message of the moderation queue or of the tasks has its own text (English, translated when the dictionary has it)
}

/** The text of a failed call: 401 with a session = expired (the session is dropped), 403 = no permission, a message of the server, else "Server error". */
export function humanError(e: unknown, authed = true): string {
  if (!isApiError(e)) return String(e instanceof Error ? e.message : e)
  if (e.status === 401 && authed) {
    dropSession()
    return tr('The session has expired — sign in again.')
  }
  if (e.status === 403) return tr('Not enough permissions.')
  if (e.status < 500 && typeof e.body.error === 'string') return translate(e.body.error)
  return tr('Server error: {status}', { status: e.status })
}

export const adminApi = <T = unknown>(method: string, path: string, from: string, body?: unknown, query?: object) => api<T>(method, `/admin${path}`, { from, body, query })

/** The identity of the token (`GET /admin/me`); `data` stays undefined while it loads. */
export function useAdminMe() {
  const token = useToken()
  return useQuery({
    queryKey: ['admin', 'me', token],
    enabled: !!token,
    queryFn: () => adminApi<Me>('GET', '/me', 'screen.adminUsers').catch((e) => { if (isApiError(e) && e.status === 401) dropSession(); throw e }),
  })
}
// --- what a person may do ----------------------------------------------------------------------------------------------------------------
// The interface is calculated from `GET /admin/me` (the roles and the effective permission names of the person): the menu, the pages, the buttons. It only decides
// what to draw; the server refuses what is not allowed (a hidden button is not security). The `admin` role passes everything.
export const isSuperuser = (me: Me) => me.roles.includes('admin')
/** Does the person have this permission (`auth.users.edit`)? */
export const can = (me: Me, permission: string) => isSuperuser(me) || me.permissions.includes(permission)
/** Does the person have any permission under a prefix: `auth.users` (any action of a model), `auth` (any model of a module)? */
export const canAny = (me: Me, prefix: string) => isSuperuser(me) || me.permissions.some((p) => p.startsWith(`${prefix}.`))
/** Does the person open the admin at all: the `admin` role or any permission. Each page and button then needs its own. */
export const canManage = (me: Me) => isSuperuser(me) || me.permissions.length > 0

/** The checks bound to the signed-in person (all false until `/me` has loaded). `can('auth.users.edit')`, `canAny('auth.users')`. */
export function usePermissions() {
  const me = useAdminMe().data
  return {
    ready: !!me,
    me,
    isAdmin: !!me && isSuperuser(me),
    can: (permission: string) => !!me && can(me, permission),
    canAny: (prefix: string) => !!me && canAny(me, prefix),
  }
}
export type Permissions = ReturnType<typeof usePermissions>

/** The catalog of all roles and permissions (`GET /admin/access`). */
export function useAccess() {
  const token = useToken()
  return useQuery({ queryKey: ['admin', 'access', token], enabled: !!token, queryFn: () => adminApi<AccessCatalog>('GET', '/access', 'screen.adminRoles') })
}

/** A list of the admin API (`{ total, items }`): the rows, the loading flag, the error text and a reload. */
export function useAdminList<T>(key: string, path: string, from: string) {
  const q = useQuery({ queryKey: ['admin', 'list', key], queryFn: async () => (await adminApi<{ items: T[] }>('GET', path, from)).items })
  return { items: q.data ?? [], loading: q.isFetching, loaded: q.isSuccess, error: q.error ? humanError(q.error) : '', reload: () => void q.refetch() }
}
/** Makes every list of the admin load again (after a write). */
export function useReloadAll() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['admin'] })
}
export const fmtDt = (rfc3339: string) => rfc3339.replace('T', ' ').slice(0, 16)
export const matches = (query: string, fields: string[]) => {
  const needle = query.trim().toLowerCase()
  return !needle || fields.some((f) => f.toLowerCase().includes(needle))
}
