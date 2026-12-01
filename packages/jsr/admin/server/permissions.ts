// The permission scheme of every service: a permission is `module.model.action` (`auth.users.list`, `system.tasks.run`, `teamfind.moderation.edit`).
//   module  who owns the model (`auth`, `system`, a service: `teamfind`)
//   model   the thing that is managed (`users`, `roles`, `tasks`, `moderation`)
//   action  what is done to it (`list`, `create`, `edit`, `remove`, `activate`, and the model's own: `run`, `cancel`)
// The name is stored as the one string; the three parts are read from it (`parsePermission`) and sent as fields by the API. A service registers its permissions
// once at start (`registerPermissions`): they are the **built-in** ones (cannot be renamed or deleted); the administrator can add custom ones on top.
// The `admin` role is a superuser: it passes every check, including the permissions registered later.
import type { AdminTables } from './types.ts'

export interface ParsedPermission {
  module: string
  model: string
  action: string
}

const PART = '[a-z][a-z0-9-]{0,31}'
/** `module.model.action`: three parts of lowercase letters, digits and dashes, joined by dots. */
export const PERMISSION_RE = new RegExp(`^${PART}\\.${PART}\\.${PART}$`)

export const permissionName = (module: string, model: string, action: string) => `${module}.${model}.${action}`

/** The parts of a permission name, or null when it is not `module.model.action`. */
export function parsePermission(name: string): ParsedPermission | null {
  if (!PERMISSION_RE.test(name)) return null
  const [module, model, action] = name.split('.') as [string, string, string]
  return { module, model, action }
}

/** The models of a module and their actions: `{ users: ['list', 'create'], roles: ['list'] }`. */
export type PermissionSpec = Record<string, readonly string[]>
/** Who gets a built-in permission when it is first created: role name -> full permission names (the `admin` role always gets all). */
export type PermissionGrants = Record<string, readonly string[]>

const builtin = new Set<string>()
const grants: Record<string, Set<string>> = {}

/**
 * Registers the permissions of a module (call at the start of the app, before the seed). `grants` names the default roles that carry some of them from the
 * start (`{ moderator: ['teamfind.moderation.list'] }`); a role that does not exist is skipped.
 */
export function registerPermissions(module: string, spec: PermissionSpec, roleGrants: PermissionGrants = {}): string[] {
  const names: string[] = []
  for (const [model, actions] of Object.entries(spec)) {
    for (const action of actions) {
      const name = permissionName(module, model, action)
      if (!PERMISSION_RE.test(name)) throw new Error(`bad permission name: ${name}`)
      builtin.add(name)
      names.push(name)
    }
  }
  for (const [role, list] of Object.entries(roleGrants)) {
    for (const name of list) if (!builtin.has(name)) throw new Error(`grant of an unregistered permission: ${name}`)
    const set = (grants[role] ??= new Set())
    for (const name of list) set.add(name)
  }
  return names
}

export const builtinPermissions = (): string[] => [...builtin].sort()
export const isBuiltinPermission = (name: string) => builtin.has(name)
export const defaultGrants = (): Record<string, string[]> => Object.fromEntries(Object.entries(grants).map(([r, s]) => [r, [...s].sort()]))

// --- the permissions of the shared admin ----------------------------------------------------------------------------------------------------
export const CRUD = ['list', 'create', 'edit', 'remove'] as const

registerPermissions(
  'auth',
  { users: [...CRUD, 'activate'], roles: CRUD, permissions: CRUD, sessions: ['list', 'remove'] },
  { moderator: ['auth.users.list', 'auth.users.activate'] },
)
registerPermissions('system', { tasks: [...CRUD, 'run', 'cancel'] })

// --- the checks --------------------------------------------------------------------------------------------------------------------------------
type Who = { roleNames: string[] }
type Rbac = Pick<AdminTables, 'roles' | 'permissions'>

export const isSuperuser = (u: Who) => u.roleNames.includes('admin')

/** The effective permission names of a person: the union over his roles (a superuser has all of those that exist). */
export function permissionsOfUser(t: Rbac, u: Who): Set<string> {
  if (isSuperuser(u)) return new Set(t.permissions.map((p) => p.name))
  const ids = new Set<string>()
  for (const r of t.roles) if (u.roleNames.includes(r.name)) for (const id of r.permissionIds) ids.add(id)
  return new Set(t.permissions.filter((p) => ids.has(p.id)).map((p) => p.name))
}

/** Does this person pass the check of one permission? The `admin` role passes every one, whatever exists. */
export function hasPermission(t: Rbac, u: Who, name: string): boolean {
  if (isSuperuser(u)) return true
  return permissionsOfUser(t, u).has(name)
}

/** Does this person open the admin at all: the `admin` role, or any permission. Each page and route then needs its own. */
export function canManage(t: Rbac, u: Who): boolean {
  return isSuperuser(u) || permissionsOfUser(t, u).size > 0
}
