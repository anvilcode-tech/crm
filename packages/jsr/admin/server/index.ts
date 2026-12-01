// The backend half of the shared admin, for the in-browser Hono backend of a prototype (`@lab/admin-server`).
export { createAdminApi, deviceLabel, newAdminSession, err, body, type AdminApi, type AdminEnv } from './api.ts'
export { createTaskEngine, TaskError, TASK_EVENT, type HandlerDef, type RunCtx, type TaskEngine, type ActionSpec, type HandlerInfo, type TaskEvent } from './tasks.ts'
export { ensureDefaultRoles, scheduledTask } from './seed.ts'
export { registerPermissions, parsePermission, permissionName, builtinPermissions, isBuiltinPermission, hasPermission, permissionsOfUser, canManage, isSuperuser, type ParsedPermission, type PermissionSpec, type PermissionGrants } from './permissions.ts'
export * from './types.ts'
