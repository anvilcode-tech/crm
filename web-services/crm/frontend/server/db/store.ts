// The data: plain arrays in memory, a snapshot to keep it across a reload, a reset that re-seeds.
import { newAdminSession, type AdminSessionRow, type AdminTables, type PermissionRow, type RoleRow, type TaskRow } from '@lab/admin-server'
import type { AutomationRule, Comment, Contact, CrmDocument, Customer, CustomerContact, Delivery, FinanceEntry, FormRequest, Lead, RuleRun, Webhook, Notification, Order, PriceBook, Product, Project, ProjectFeature, WorkspaceRole, Quote, Reminder, Seller, Task, Ticket, TimeEntry, WikiArticle } from '../../shared/schemas'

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

// --- the SaaS isolation: organizations, workspaces, their members and invitations (backend/src/services/workspaces.rs) ---------------------------
export interface OrganizationRow {
  id: string
  name: string
  /** the person who made it with their first workspace (null when that account is gone) */
  owner_id: string | null
  created_at: string
}
export interface WorkspaceRow {
  id: string
  organization_id: string
  name: string
  description: string
  currency: string
  created_at: string
}
export interface MemberRow {
  id: string
  workspace_id: string
  user_id: string
  role: WorkspaceRole
  created_at: string
  /** CRM-10 (people) */
  position_id: string | null
  salary_minor: number
  hours_per_month: number
}
export interface DepartmentRow {
  id: string
  workspace_id: string
  name: string
  created_at: string
}
export interface PositionRow {
  id: string
  workspace_id: string
  department_id: string
  name: string
  default_salary_minor: number
  created_at: string
}
export interface InviteRow {
  id: string
  workspace_id: string
  /** lower case */
  email: string
  role: WorkspaceRole
  invited_by: string | null
  created_at: string
}

/** A CRM record: every one belongs to a workspace (the answers of the routes leave the field out, like the backend). */
export type Scoped<T> = T & { workspace_id: string }
/** A seller as kept: the order count, revenue and commission are computed for each answer. */
export type SellerRow = Omit<Seller, 'orders' | 'revenue_minor' | 'commission_minor'>
/** An order as kept: the names of the customer and the seller are looked up for each answer. */
export type OrderRow = Omit<Order, 'customer_name' | 'seller_name'>

/** A project as kept: the name of the customer and the counts of the roadmap are looked up for each answer. */
export type ProjectRow = Omit<Project, 'customer_name' | 'features' | 'released'>

/** The history of the leads (`crm_events` of the backend). */
export interface LeadEvent {
  id: string
  created_at: string
  kind: 'lead.created' | 'lead.stage_changed' | 'lead.updated'
  lead_id: string
  before: Lead | null
  after: Lead
}
/** The settings of the integrations of a workspace: one row. */
export interface IntegrationRow {
  id: string
  form_key: string
  telegram_bot: string
  telegram_chat: string
}

export interface Tables {
  users: UserRow[]
  sessions: SessionRow[]
  tokens: TokenRow[]
  roles: RoleRow[]
  permissions: PermissionRow[]
  /** the system tasks of the admin (`tasks` is the CRM's own table) */
  system_tasks: TaskRow[]
  // the tenants
  organizations: OrganizationRow[]
  workspaces: WorkspaceRow[]
  workspace_members: MemberRow[]
  workspace_invites: InviteRow[]
  departments: DepartmentRow[]
  positions: PositionRow[]
  // the CRM collections: every row has the `workspace_id` of its workspace
  leads: Scoped<Lead>[]
  contacts: Scoped<Contact>[]
  customers: Scoped<Customer>[]
  customer_contacts: Scoped<CustomerContact>[]
  sellers: Scoped<SellerRow>[]
  orders: Scoped<OrderRow>[]
  finance_entries: Scoped<FinanceEntry>[]
  tasks: Scoped<Task>[]
  time_entries: Scoped<TimeEntry>[]
  reminders: Scoped<Reminder>[]
  products: Scoped<Product>[]
  price_books: Scoped<PriceBook>[]
  quotes: Scoped<Quote>[]
  documents: Scoped<CrmDocument>[]
  tickets: Scoped<Ticket>[]
  rules: Scoped<AutomationRule>[]
  comments: Scoped<Comment>[]
  notifications: Scoped<Notification>[]
  articles: Scoped<WikiArticle>[]
  projects: Scoped<ProjectRow>[]
  project_features: Scoped<ProjectFeature>[]
  // the automation and the integrations
  lead_events: Scoped<LeadEvent>[]
  rule_runs: Scoped<Omit<RuleRun, 'rule_name' | 'lead_exists'>>[]
  integrations: Scoped<IntegrationRow>[]
  form_requests: Scoped<Omit<FormRequest, 'lead_exists'>>[]
  webhooks: Scoped<Webhook>[]
  deliveries: Scoped<Delivery>[]
}
export type TableName = keyof Tables
/** The tables of the tenants (organizations, workspaces, members, invitations) and of the people of a workspace (departments, positions). */
export const TENANT_TABLES = ['organizations', 'workspaces', 'workspace_members', 'workspace_invites', 'departments', 'positions'] as const
export type TenantTable = (typeof TENANT_TABLES)[number]
/** The CRM collections: the ones with a string `id` and a `workspace_id` the generic helpers of the repo work on. */
export type CrmTable = Exclude<TableName, 'users' | 'sessions' | 'tokens' | 'roles' | 'permissions' | 'system_tasks' | TenantTable>

export const CRM_TABLES: CrmTable[] = [
  'leads', 'contacts', 'customers', 'customer_contacts', 'sellers', 'orders', 'finance_entries', 'tasks', 'time_entries', 'reminders', 'products', 'price_books', 'quotes', 'documents', 'tickets', 'rules', 'comments', 'notifications', 'articles', 'projects', 'project_features',
  'lead_events', 'rule_runs', 'integrations', 'form_requests', 'webhooks', 'deliveries',
]
export const TABLES: TableName[] = ['users', 'sessions', 'tokens', 'roles', 'permissions', 'system_tasks', ...TENANT_TABLES, ...CRM_TABLES]

const empty = (): Tables => ({
  users: [], sessions: [], tokens: [], roles: [], permissions: [], system_tasks: [],
  organizations: [], workspaces: [], workspace_members: [], workspace_invites: [], departments: [], positions: [],
  leads: [], contacts: [], customers: [], customer_contacts: [], sellers: [], orders: [], finance_entries: [], tasks: [], time_entries: [], reminders: [], products: [], price_books: [], quotes: [], documents: [], tickets: [], rules: [], comments: [], notifications: [], articles: [], projects: [], project_features: [],
  lead_events: [], rule_runs: [], integrations: [], form_requests: [], webhooks: [], deliveries: [],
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
