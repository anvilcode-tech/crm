// The rows the shared admin works on. The host app keeps them in its own store: its user and session rows are supersets of these (extra fields are fine),
// and its `tables` object has the five arrays below. `AdminTables` is what the admin reads and writes.

export interface AdminUserRow {
  id: string
  email: string
  name: string
  createdAt: number
  passwordHash: string
  /** the names of the roles the person carries (`admin` passes every check) */
  roleNames: string[]
}
export interface AdminSessionRow {
  id: string // the bearer token
  sid: string // the id the admin shows and ends (the token itself is never listed)
  userId: string
  createdAt: number
  lastActive: number
  device: string // "Chrome · macOS"
  ip: string
}
/** A role: its permissions by id (the `admin` role passes every check, whatever it lists). */
export interface RoleRow {
  id: string
  name: string
  permissionIds: string[]
  created_at: string
}
export interface PermissionRow {
  id: string
  /** `module.model.action` (see permissions.ts) */
  name: string
  created_at: string
}
export type TaskStatus = 'pending' | 'in progress' | 'paused' | 'completed' | 'cancelled' | 'failed'
export type TaskSchedule = { type: 'interval'; value: number } | { type: 'cron'; value: string } | { type: 'delay'; value: number }
/** A system task as the admin API shows it (the names are the ones of `system_tasks::Task`). */
export interface TaskRow {
  id: string
  name: string
  description: string
  handler: string
  payload: unknown
  steps: { name: string; done: boolean }[]
  progress: number // 0..1
  status: TaskStatus
  schedule: TaskSchedule | null
  next_run_at: string | null
  started_at: string | null
  completed_at: string | null
  error: string | null
  runs: number
  updated_at: string
  created_at: string
}

/** The five tables of the admin. A reset or a restore replaces the arrays, so the admin asks `host.tables()` at the time of each call. */
export interface AdminTables<U extends AdminUserRow = AdminUserRow> {
  users: U[]
  sessions: AdminSessionRow[]
  roles: RoleRow[]
  permissions: PermissionRow[]
  tasks: TaskRow[]
}

/** The runner of a repository call: the delay and the `db` trace event of the query (the host's own, see its repo). */
export type Run = <T>(table: string, op: string, query: string, input: unknown, fn: () => T, rows?: (r: T) => unknown[]) => Promise<T>

/** What the shared admin needs from the app it runs in. */
export interface AdminBackendHost<U extends AdminUserRow = AdminUserRow> {
  /** The live tables (the store's own object, so a task may replace an array). */
  tables(): AdminTables<U>
  nextId(prefix: string): string
  /** The trace runner of the request (`c` is the Hono context of the call). */
  run(c: unknown): Run
  /** Writes the snapshot of the store (after a task changes). */
  save(): void
  sleep(ms: number): Promise<void>
  /** Is the address of this account confirmed? (Each app keeps that in its own field.) */
  isConfirmed(u: U): boolean
  /** Makes an account (the host fills its own fields: slug, profile, `active`...). The admin sets the roles after it. */
  createUser(c: unknown, v: { name: string; email: string; emailConfirmed: boolean; passwordHash: string }): Promise<U>
  /** Deletes an account with everything of it (the host knows its own tables). */
  deleteAccount(c: unknown, id: string): Promise<void>
  /** Called after the admin changed an account: the host stores `emailConfirmed` in its own field here (it is not written by the admin), and keeps the others in step (e.g. `active`). */
  afterPatch?(u: U, set: Partial<Pick<AdminUserRow, 'email' | 'name' | 'roleNames' | 'passwordHash'> & { emailConfirmed: boolean }>): void
  /** How a password is stored / checked (the prototypes keep `h:<password>`). */
  hashPassword?(password: string): string
}
