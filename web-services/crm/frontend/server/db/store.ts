// The data: plain arrays in memory, a snapshot to keep it across a reload, a reset that re-seeds.
import { newAdminSession, type AdminSessionRow, type AdminTables, type PermissionRow, type RoleRow, type TaskRow } from '@lab/admin-server'
import type { Account, AccountContact, AutomationRule, Comment, Contact, CrmDocument, Lead, Notification, PriceBook, Product, Quote, Reminder, Task, Ticket, TimeEntry, WikiArticle } from '../../shared/schemas'

export interface UserRow {
  id: string
  name: string
  email: string
  /** the address is confirmed (the sign-in refuses an account that is not) */
  active: boolean
  createdAt: number
  passwordHash: string
  /** the roles of the shared admin (packages/jsr/admin): `admin` passes every check, `user` is everybody else */
  roleNames: string[]
  /** the interface language kept on the account (`PUT /auth/preferences`), null = detect automatically */
  locale: 'en' | 'ru' | null
}
// the sessions, roles, permissions and system tasks are the rows of the shared admin (packages/jsr/admin/server/types.ts)
export type SessionRow = AdminSessionRow
export interface TokenRow {
  id: string // the token in the link
  userId: string
  kind: 'verify' | 'reset'
  used: boolean
  createdAt: number
  expiresAt: number
}
export interface Mail {
  id: string
  to: string
  from: string
  subject: string
  text: string
  html: string
  template: string
  userId: string | null
  createdAt: number
  status: 'delivered' | 'failed'
  error?: string
}

export interface Tables {
  users: UserRow[]
  sessions: SessionRow[]
  tokens: TokenRow[]
  roles: RoleRow[]
  permissions: PermissionRow[]
  /** the system tasks of the admin (`tasks` is the CRM's own table) */
  system_tasks: TaskRow[]
  // the CRM collections (one shared workspace)
  leads: Lead[]
  contacts: Contact[]
  accounts: Account[]
  account_contacts: AccountContact[]
  tasks: Task[]
  time_entries: TimeEntry[]
  reminders: Reminder[]
  products: Product[]
  price_books: PriceBook[]
  quotes: Quote[]
  documents: CrmDocument[]
  tickets: Ticket[]
  rules: AutomationRule[]
  comments: Comment[]
  notifications: Notification[]
  articles: WikiArticle[]
}
export type TableName = keyof Tables
/** The CRM collections: the ones with a string `id` the generic helpers of the repo work on. */
export type CrmTable = Exclude<TableName, 'users' | 'sessions' | 'tokens' | 'roles' | 'permissions' | 'system_tasks'>

export const CRM_TABLES: CrmTable[] = ['leads', 'contacts', 'accounts', 'account_contacts', 'tasks', 'time_entries', 'reminders', 'products', 'price_books', 'quotes', 'documents', 'tickets', 'rules', 'comments', 'notifications', 'articles']
export const TABLES: TableName[] = ['users', 'sessions', 'tokens', 'roles', 'permissions', 'system_tasks', ...CRM_TABLES]

const empty = (): Tables => ({
  users: [], sessions: [], tokens: [], roles: [], permissions: [], system_tasks: [],
  leads: [], contacts: [], accounts: [], account_contacts: [], tasks: [], time_entries: [], reminders: [], products: [], price_books: [], quotes: [], documents: [], tickets: [], rules: [], comments: [], notifications: [], articles: [],
})

export const store: { tables: Tables; mails: Mail[]; counters: Record<string, number> } = {
  tables: empty(),
  mails: [],
  counters: {},
}

/** The tables the shared admin works on, as one object: its system tasks live in `system_tasks` (the CRM has its own `tasks`). Read at call time: a reset replaces the arrays. */
export function adminTables(): AdminTables<UserRow> {
  const T = () => store.tables
  return {
    get users() { return T().users }, set users(v) { T().users = v },
    get sessions() { return T().sessions }, set sessions(v) { T().sessions = v },
    get roles() { return T().roles }, set roles(v) { T().roles = v },
    get permissions() { return T().permissions }, set permissions(v) { T().permissions = v },
    get tasks() { return T().system_tasks }, set tasks(v) { T().system_tasks = v },
  }
}
/** A new session row of a person (the login, the debug facade). */
export const newSession = (userId: string, device = 'Unknown', ip = ''): SessionRow => newAdminSession(nextId, userId, device, ip)

export function nextId(prefix: string): string {
  const n = (store.counters[prefix] ?? 0) + 1
  store.counters[prefix] = n
  return `${prefix}_${n}`
}

export interface Snapshot {
  tables: Tables
  mails: Mail[]
  counters: Record<string, number>
}

export function snapshot(): Snapshot {
  return { tables: store.tables, mails: store.mails, counters: store.counters }
}

export function restore(s: Snapshot): void {
  store.tables = { ...empty(), ...s.tables }
  store.mails = s.mails
  store.counters = s.counters
}

export function clear(): void {
  store.tables = empty()
  store.mails = []
  store.counters = {}
}
