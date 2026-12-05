// The JSON contract of the crm service: zod schemas of the request bodies and the types of the rows, shared by the Hono routes (server/), the in-page mocks and the screens (src/).
// The loco backend (backend/src/controllers, backend/src/services) answers exactly these shapes; `README.md` lists the routes. Field names are snake_case, ids are strings.
// Every error is `{ "error": "<English text>" }`: the screens show it through tr() (src/core/i18n/ru.ts has the Russian). The texts of the rules are the ones of the legacy service.
//   400 = a rule of the service is broken (the text says which), 401 = no session, 404 = `{ "error": "<Thing> not found" }`, 409 = a conflict, 422 = a body that cannot be read (`invalid body`).
import { z } from 'zod'

// --- accounts (the loco shapes of the auth controller: the same in every service) -------------------------------------------------------
/** The minimum length of a new password. A login does not check it: the demo account has `pass`. */
export const MIN_PASSWORD = 8
const email = z.string().trim().email('Enter a valid email, e.g. name@example.com')

export const Login = z.object({ email, password: z.string().min(1, 'Fill in the “{what}” field.') })
export type Login = z.infer<typeof Login>

export const Register = z
  .object({
    name: z.string().trim().min(1, 'Fill in the “{what}” field.'),
    email,
    password: z.string().min(MIN_PASSWORD, 'Password must be at least {min} characters.'),
    passwordConfirm: z.string(),
  })
  .refine((v) => v.password === v.passwordConfirm, { path: ['passwordConfirm'], message: 'Passwords do not match.' })
export type Register = z.infer<typeof Register>
/** What POST /auth/register takes (loco's RegisterParams): the repeat of the password stays in the form. */
export const RegisterBody = z.object({ name: z.string().trim().min(1, 'Fill in the “{what}” field.'), email, password: z.string().min(MIN_PASSWORD, 'Password must be at least {min} characters.') })

export const Forgot = z.object({ email })
export type Forgot = z.infer<typeof Forgot>

export const Reset = z
  .object({ token: z.string(), password: z.string().min(MIN_PASSWORD, 'Password must be at least {min} characters.'), passwordConfirm: z.string() })
  .refine((v) => v.password === v.passwordConfirm, { path: ['passwordConfirm'], message: 'Passwords do not match.' })
export type Reset = z.infer<typeof Reset>
/** What POST /auth/reset takes (loco's ResetParams). */
export const ResetBody = z.object({ token: z.string(), password: z.string().min(MIN_PASSWORD, 'Password must be at least {min} characters.') })

export const LOCALES = ['en', 'ru'] as const
export type Locale = (typeof LOCALES)[number]
/** The theme choice of the browser (kept in localStorage only). */
export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]
/** `PUT /auth/preferences` (the same call as teamfind, mobile-parts and crm): the interface language of the account; `system` (detect automatically) clears it. */
export const PREFERENCE_LOCALES = ['en', 'ru', 'system'] as const
export const UpdatePreferences = z.object({ locale: z.enum(PREFERENCE_LOCALES) })
export type UpdatePreferences = z.infer<typeof UpdatePreferences>

/** `GET /api/crm/me`: the signed-in person for the cabinet. `handle` is the name teammates @mention (the part of the e-mail before the @, lower case, `[a-z0-9._-]` only);
 *  `can_manage` = may open `/app/admin` (the `admin` role or any permission); `locale` = the language kept on the account (`en`, `ru`) or null (detect automatically). */
export interface Me {
  id: string
  name: string
  email: string
  handle: string
  roles: string[]
  can_manage: boolean
  locale: Locale | null
}

// --- leads (sales) ----------------------------------------------------------------------------------------------------------------------------
export const LEAD_STAGES = ['New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'] as const
export type LeadStage = (typeof LEAD_STAGES)[number]
/** The stages a card can be moved to on the pipeline board (Won and Lost are closed from the edit page, with a reason). */
export const LEAD_MOVE_TARGETS = ['New', 'Qualified', 'Proposal', 'Negotiation'] as const
export interface Lead {
  id: string
  name: string
  company: string
  email: string
  status: LeadStage
  /** 0..100 */
  qualification_score: number
  /** kept only for Won and Lost (and then required) */
  outcome_reason: string | null
  phone: string
  /** where it came from: the site of the form, `import`, or empty (made in the cabinet) */
  source: string
  /** who works on it */
  owner: string
  note: string
  created_at: string
}
/** POST /leads: a new lead is `New` with score 0. */
const LEAD_EXTRAS = { phone: z.string().nullish(), owner: z.string().nullish(), note: z.string().nullish() }
export const LeadCreate = z.object({ name: z.string(), company: z.string(), email: z.string(), ...LEAD_EXTRAS })
/** PUT /leads/{id}: every editable field; a missing phone, owner or note stays as it is. */
export const LeadReplace = z.object({ name: z.string(), company: z.string(), email: z.string(), status: z.string(), qualification_score: z.number().int(), outcome_reason: z.string().nullish(), ...LEAD_EXTRAS })
/** PATCH /leads/{id}: the pipeline move (status, score, reason). */
export const LeadPatch = z.object({ status: z.string(), qualification_score: z.number().int(), outcome_reason: z.string().nullish() })

// --- contacts and accounts (directory) --------------------------------------------------------------------------------------------------------
export interface Contact {
  id: string
  name: string
  email: string
  company: string
  title: string
}
export const ContactInput = z.object({ name: z.string(), email: z.string(), company: z.string().nullish(), title: z.string().nullish() })
export const CONTACT_SORTS = ['name', 'email', 'company', 'title'] as const
export interface CompanyCount {
  name: string
  count: number
}
/** `GET /contacts/search?q=&company=&sort=&order=&page=&per_page=`: one page plus what the list screen needs around it (see the legacy `build_page`). */
export interface ContactPage {
  items: Contact[]
  /** the contacts that match the search and the company filter */
  total: number
  page: number
  per_page: number
  pages: number
  sort: (typeof CONTACT_SORTS)[number]
  order: 'asc' | 'desc'
  /** companies of the contacts that match the search text (the company filter ignored), most contacts first, at most 200 */
  companies: CompanyCount[]
  /** all contacts, whatever the filters */
  total_all: number
  /** how many different companies (case-insensitive) all contacts belong to */
  company_count: number
  with_title: number
}

// --- customers (the former accounts) and their contacts -----------------------------------------------------------------------------------
export interface Customer {
  id: string
  name: string
  industry: string
  website: string
  phone: string
  email: string
  notes: string
}
/** POST /customers, PUT /customers/{id}: 400 `Customer name is required`; a non-empty email must be valid. */
export const CustomerInput = z.object({ name: z.string(), industry: z.string().nullish(), website: z.string().nullish(), phone: z.string().nullish(), email: z.string().nullish(), notes: z.string().nullish() })
export interface CustomerContact {
  id: string
  customer_id: string
  name: string
  email: string
  title: string
  phone: string
}
export const CustomerContactInput = z.object({ name: z.string(), email: z.string(), title: z.string().nullish(), phone: z.string().nullish() })

// --- tasks, time and reminders (productivity) -------------------------------------------------------------------------------------------------
export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const
export const TASK_STATUSES = ['todo', 'in_progress', 'done'] as const
export type TaskPriority = (typeof TASK_PRIORITIES)[number]
export type TaskStatus = (typeof TASK_STATUSES)[number]
export interface Task {
  id: string
  title: string
  description: string | null
  /** YYYY-MM-DD or none */
  due_date: string | null
  priority: TaskPriority
  assignee: string | null
  status: TaskStatus
}
/** POST /tasks: a new task is `todo`. */
export const TaskCreate = z.object({ title: z.string(), description: z.string().nullish(), due_date: z.string().nullish(), priority: z.string(), assignee: z.string().nullish() })
/** PUT /tasks/{id} */
export const TaskReplace = TaskCreate.extend({ status: z.string() })
/** PATCH /tasks/{id} */
export const TaskPatch = z.object({ status: z.string() })
/** A timer of a task (`GET|POST /tasks/{id}/time-tracking[/start|/stop]`); the times are Unix seconds, a running entry (`stopped_at` null) counts up to now. */
export interface TimeEntry {
  id: string
  task_id: string
  started_at: number
  stopped_at: number | null
  duration_seconds: number
}
/** A private note on a task (`GET|POST /tasks/{id}/reminders`, `POST /tasks/{id}/reminders/{rid}/dismiss`); the list holds the active ones only. Unix seconds. */
export interface Reminder {
  id: string
  task_id: string
  message: string
  created_at: number
  dismissed_at: number | null
}
export const ReminderInput = z.object({ message: z.string() })

// --- products and price books (catalog) -------------------------------------------------------------------------------------------------------
export const STOCK_STATUSES = ['in_stock', 'low_stock', 'out_of_stock'] as const
export type StockStatus = (typeof STOCK_STATUSES)[number]
export interface Product {
  id: string
  name: string
  sku: string
  description: string
  /** a number of currency units (2.5 = 2.50) */
  price: number
  stock_status: StockStatus
}
export const ProductInput = z.object({ name: z.string(), sku: z.string(), description: z.string(), price: z.number(), stock_status: z.string() })

export interface PriceTier {
  /** the first quantity the price applies to; the first tier starts at 1 */
  min_quantity: number
  /** hundredths of the currency unit */
  unit_price_minor: number
}
export interface PriceBookEntry {
  product_id: string
  sku: string
  name: string
  tiers: PriceTier[]
}
export interface BundleDiscount {
  id: string
  name: string
  /** at least two distinct product ids of the book */
  product_ids: string[]
  /** 1000 = 10 %, at most 10000 */
  discount_basis_points: number
}
export interface PriceBook {
  id: string
  name: string
  /** three upper-case letters */
  currency: string
  /** sorted by product_id */
  entries: PriceBookEntry[]
  /** sorted by id */
  bundles: BundleDiscount[]
}
const priceTier = z.object({ min_quantity: z.number().int(), unit_price_minor: z.number().int() })
export const PriceBookInput = z.object({
  name: z.string(),
  currency: z.string(),
  entries: z.array(z.object({ product_id: z.string(), sku: z.string(), name: z.string(), tiers: z.array(priceTier) })),
  bundles: z.array(z.object({ id: z.string(), name: z.string(), product_ids: z.array(z.string()), discount_basis_points: z.number().int() })).default([]),
})
/** POST /price-books/{id}/quote: product id -> quantity (positive). */
export const QuoteRequest = z.object({ quantities: z.record(z.string(), z.number().int()) })
export interface QuoteLine {
  product_id: string
  name: string
  quantity: number
  unit_price_minor: number
  line_total_minor: number
}
export interface AppliedBundle {
  bundle_id: string
  bundle_name: string
  occurrences: number
  discount_minor: number
}
export interface PriceQuote {
  price_book_id: string
  currency: string
  lines: QuoteLine[]
  subtotal_minor: number
  bundle_discounts: AppliedBundle[]
  total_discount_minor: number
  total_minor: number
}

// --- quotes and documents ---------------------------------------------------------------------------------------------------------------------
export const QUOTE_STATUSES = ['Draft', 'Sent', 'Accepted', 'Declined', 'Expired'] as const
export const DOCUMENT_STATUSES = ['Draft', 'Final'] as const
export interface QuoteLineItem {
  description: string
  quantity: number
  unit_price_minor: number
}
export interface Quote {
  id: string
  /** `Q-` and the first 8 characters of a random id, upper case; never changes */
  quote_number: string
  customer_name: string
  customer_email: string
  currency: string
  line_items: QuoteLineItem[]
  /** the sum of quantity x unit price over the lines, computed by the server */
  total_minor: number
  status: (typeof QUOTE_STATUSES)[number]
  valid_until: string | null
  notes: string | null
}
const quoteLine = z.object({ description: z.string(), quantity: z.number().int(), unit_price_minor: z.number().int() })
/** POST /documents/quotes: a new quote is `Draft`. */
export const QuoteCreate = z.object({ customer_name: z.string(), customer_email: z.string(), currency: z.string(), line_items: z.array(quoteLine), valid_until: z.string().nullish(), notes: z.string().nullish() })
/** PUT /documents/quotes/{id} */
export const QuoteReplace = QuoteCreate.extend({ status: z.string() })
/** PATCH /documents/quotes/{id} */
export const QuotePatch = z.object({ status: z.string() })
export interface CrmDocument {
  id: string
  /** the quote it belongs to, or null */
  quote_id: string | null
  title: string
  /** plain text only */
  content: string
  status: (typeof DOCUMENT_STATUSES)[number]
}
/** POST /documents: a new document is `Draft`. */
export const DocumentCreate = z.object({ quote_id: z.string().nullish(), title: z.string(), content: z.string() })
/** PATCH /documents/{id} */
export const DocumentUpdate = z.object({ title: z.string(), content: z.string(), status: z.string() })

// --- support ----------------------------------------------------------------------------------------------------------------------------------
export const TICKET_PRIORITIES = ['low', 'medium', 'high'] as const
export const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const
export interface Ticket {
  id: string
  title: string
  description: string
  priority: (typeof TICKET_PRIORITIES)[number]
  status: (typeof TICKET_STATUSES)[number]
}
/** POST /support: a new ticket is `open`. */
export const TicketCreate = z.object({ title: z.string(), description: z.string(), priority: z.string() })
export const TicketReplace = TicketCreate.extend({ status: z.string() })
export const TicketPatch = z.object({ status: z.string() })

// --- automation rules: a trigger, a condition and an action (backend/src/services/engine.rs runs them) ------------------------------------------
/** `lead_changed` also answers a new lead: the rule runs when its condition starts to hold. `lead_idle`: an open lead nobody changed for `days` days. */
export const TRIGGERS = ['lead_created', 'stage_changed', 'lead_changed', 'lead_idle'] as const
export type Trigger = (typeof TRIGGERS)[number]
/** `always` = no condition */
export const CONDITION_FIELDS = ['always', 'lead_status', 'qualification_score'] as const
export const COMPARISON_OPERATORS = ['equals', 'not_equals', 'greater_than', 'less_than'] as const
export const ACTION_KINDS = ['set_lead_status', 'assign_owner', 'create_task', 'notify_telegram', 'notify_email'] as const
export interface AutomationRule {
  id: string
  name: string
  trigger: Trigger
  /** 1..365 for `lead_idle`, else 0 */
  days: number
  condition: { field: (typeof CONDITION_FIELDS)[number]; operator: (typeof COMPARISON_OPERATORS)[number]; value: string }
  action: { kind: (typeof ACTION_KINDS)[number]; value: string }
  /** a new rule is disabled */
  enabled: boolean
}
/** POST /automation and PUT /automation/{id} (a replace keeps `enabled`; `POST /automation/{id}/enable|disable` switches it). An unknown field or operator is a 422. */
export const RuleInput = z.object({
  name: z.string(),
  trigger: z.enum(TRIGGERS).default('lead_changed'),
  days: z.number().int().default(0),
  condition: z.object({ field: z.enum(CONDITION_FIELDS), operator: z.enum(COMPARISON_OPERATORS), value: z.string() }),
  action: z.object({ kind: z.enum(ACTION_KINDS), value: z.string() }),
})

/** GET /automation-runs: what the rules did, newest first (100). */
export interface RuleRun {
  id: string
  created_at: string
  rule_id: string
  rule_name: string
  lead_id: string
  lead_name: string
  /** the lead is still there */
  lead_exists: boolean
  ok: boolean
  detail: string
}

// --- integrations (backend/src/services/integrations.rs); only a manager of the workspace ----------------------------------------------------------
export const WEBHOOK_EVENTS = ['lead.created', 'lead.stage_changed', 'lead.updated'] as const
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]
export interface Webhook {
  id: string
  url: string
  events: WebhookEvent[]
  enabled: boolean
  /** only in the answer that made it */
  secret?: string
}
export interface FormRequest {
  id: string
  created_at: string
  source: string
  name: string
  result: 'new' | 'repeated'
  lead_id: string
  lead_exists: boolean
}
export interface Delivery {
  id: string
  created_at: string
  channel: 'telegram' | 'email' | 'webhook'
  target: string
  state: 'waiting' | 'sent' | 'failed'
  attempts: number
  next_at: string
  error: string
}
export interface TelegramState {
  /** the name of the bot, empty when there is none */
  bot: string
  /** the title of the chat */
  chat: string
  connected: boolean
  /** the last answer of Telegram, when it was an error */
  error: string
}
export interface TelegramChat {
  id: string
  title: string
}
/** GET /integrations. The token of the bot and the secrets of the webhooks are never in it. */
export interface Integrations {
  form: { url: string; requests: FormRequest[] }
  telegram: TelegramState
  webhooks: Webhook[]
  deliveries: Delivery[]
}
export const BotInput = z.object({ token: z.string() })
export const ChatInput = z.object({ id: z.string(), title: z.string() })
export const WebhookInput = z.object({ url: z.string(), events: z.array(z.string()), enabled: z.boolean().nullish() })

// --- import and export (backend/src/services/exchange.rs); only a manager of the workspace --------------------------------------------------------
export const IMPORT_KINDS = ['leads', 'contacts', 'customers'] as const
export type ImportKind = (typeof IMPORT_KINDS)[number]
export const IMPORT_MAX_ROWS = 5000
const importText = z.string().default('')
export const ImportRow = z.object({ name: importText, company: importText, email: importText, phone: importText, title: importText, status: importText, owner: importText, note: importText, created: importText })
export type ImportRow = z.infer<typeof ImportRow>
/** POST /import/{kind} */
export const ImportInput = z.object({ rows: z.array(ImportRow) })
export interface ImportResult {
  created: number
  /** `row` counts from 1, without the line of the headings */
  skipped: { row: number; name: string; reason: string }[]
}
/** GET /export/{kind}: CSV; GET /export: everything as JSON. */
export const EXPORT_KINDS = ['leads', 'contacts', 'customers', 'tasks', 'lead-history'] as const
export type ExportKind = (typeof EXPORT_KINDS)[number]

// --- the team hub: comments, notifications, wiki ----------------------------------------------------------------------------------------------
export const COMMENT_ENTITY_TYPES = ['workspace', 'project', 'task', 'contact', 'deal'] as const
export interface Comment {
  id: string
  entity_type: (typeof COMMENT_ENTITY_TYPES)[number]
  entity_id: string
  author_id: string
  author_name: string
  body: string
  /** the names after an @ in the body (letters, digits, `_`, `-`, `.`; unique, in order) */
  mentions: string[]
  /** ISO 8601, UTC, milliseconds */
  created_at: string
}
/** POST /team-hub/comments. The author is the signed-in person (`Me.handle` and `Me.name`) unless `author_id` / `author_name` are given. A mention of somebody else makes a notification for them. */
export const CommentInput = z.object({ entity_type: z.string(), entity_id: z.string(), body: z.string(), author_id: z.string().nullish(), author_name: z.string().nullish() })
export interface Notification {
  id: string
  /** the handle that was mentioned */
  user_id: string
  actor_id: string
  actor_name: string
  kind: 'mention'
  /** `<actor_name> mentioned you in a comment` */
  message: string
  entity_type: string
  entity_id: string
  comment_id: string
  read: boolean
  created_at: string
}
/** PATCH /team-hub/notifications/{id}: marks it read; `user_id` defaults to the handle of the signed-in person and must be the owner of the notification (else 404). */
export const MarkRead = z.object({ user_id: z.string().nullish() })
export interface WikiArticle {
  id: string
  title: string
  summary: string
  body: string
  author_id: string
  author_name: string
  /** ISO 8601, UTC, milliseconds */
  updated_at: string
}
/** POST /team-hub/wiki and PATCH /team-hub/wiki/{id} (the author is the signed-in person unless given). */
export const ArticleInput = z.object({ title: z.string(), summary: z.string(), body: z.string(), author_id: z.string().nullish(), author_name: z.string().nullish() })

// --- projects and their roadmaps --------------------------------------------------------------------------------------------------------------
/** The state of a feature on the web or in the phone app; `na` = this part does not need it. */
export const FEATURE_STATES = ['done', 'partial', 'missing', 'na'] as const
export type FeatureState = (typeof FEATURE_STATES)[number]
/** How far a feature is released; `none` = not built yet. */
export const FEATURE_RELEASES = ['none', 'local', 'staging', 'production'] as const
export type FeatureRelease = (typeof FEATURE_RELEASES)[number]
/** The tests a feature has: a browser test of the real service and a test of the API (only `both` is done), one of the two, a test on demo data only, none. */
export const FEATURE_TESTS = ['both', 'e2e', 'api', 'demo', 'none'] as const
export type FeatureTests = (typeof FEATURE_TESTS)[number]
/** A product the team makes (a site, an app), for a customer or its own. */
export interface Project {
  id: string
  name: string
  website: string
  description: string
  customer_id: string | null
  customer_name: string | null
  /** what to do next, the first one first */
  next_steps: string[]
  /** ISO 8601, UTC, milliseconds; a change of the roadmap moves it too */
  updated_at: string
  /** how many features the roadmap has, and how many of them are in production on the web */
  features: number
  released: number
}
export interface ProjectFeature {
  id: string
  project_id: string
  group: string
  name: string
  description: string
  web: FeatureState
  phone: FeatureState
  web_release: FeatureRelease
  phone_release: FeatureRelease
  tests: FeatureTests
  /** the code changed after the last run of the tests: they are not done until they ran again */
  rerun: boolean
  missing: string[]
  tasks: string[]
  test_files: string[]
}
/** GET /projects/{id}: the project with its roadmap, in the order of the roadmap. */
export interface ProjectDetail extends Project {
  roadmap: ProjectFeature[]
}
const textList = z.array(z.string()).nullish()
/** POST /projects, PUT /projects/{id}: 400 `Project name is required`, 404 `Customer not found`. */
export const ProjectInput = z.object({ name: z.string(), website: z.string().nullish(), description: z.string().nullish(), customer_id: z.string().nullish(), next_steps: textList })
/** POST /projects/{id}/features (at the end of the roadmap), PUT /projects/{id}/features/{id}: 400 `Feature name is required`, `Group is required`, `Web must be one of: ...` */
export const FeatureInput = z.object({
  group: z.string(), name: z.string(), description: z.string().nullish(), web: z.string().nullish(), phone: z.string().nullish(), web_release: z.string().nullish(), phone_release: z.string().nullish(),
  tests: z.string().nullish(), rerun: z.boolean().nullish(), missing: textList, tasks: textList, test_files: textList,
})
/** PUT /projects/{id}/roadmap: puts a whole roadmap in place of the old one (an import from a file); without `next_steps` they stay. */
export const RoadmapInput = z.object({ next_steps: textList, features: z.array(FeatureInput) })

// --- analytics, overview, admin ---------------------------------------------------------------------------------------------------------------
export interface Count {
  label: string
  count: number
}
/** GET /analytics/pipeline: the leads by status (labels sorted alphabetically; an empty status is `Unspecified`). */
export interface Distribution {
  total: number
  counts: Count[]
}
/** GET /analytics/tasks */
export interface TaskAnalytics {
  total: number
  by_status: Count[]
  by_priority: Count[]
}
/** GET /overview: the numbers of the first screen. "Open" = the status is not one of won, lost, done, completed, closed, resolved, converted. `leads_by_status` follows the stages' order. */
export interface Overview {
  open_leads: number
  open_tasks: number
  contacts: number
  customers: number
  /** orders in new, confirmed, paid or shipped */
  open_orders: number
  open_tickets: number
  leads_by_status: Count[]
  /** the last 6 tasks created, newest first */
  recent_tasks: { id: string; title: string; status: TaskStatus }[]
}
/** GET /stats (the page "Workspace data"): the records of every collection of the current workspace. */
export interface CollectionStat {
  key: string
  label: string
  /** the cabinet path of the collection, `/app/leads` ... */
  path: string
  count: number
}
export interface Stats {
  collections: CollectionStat[]
  total: number
}

// --- organizations, workspaces and the team (the SaaS isolation) --------------------------------------------------------------------------
// Every data route works inside one workspace: the cabinet sends its id in the header `X-Workspace` (without it the server takes the first workspace of the person).
// 404 `Workspace not found` = not a member (or no such workspace), 409 `Create a workspace first` = the person has none.
export const WORKSPACE_ROLES = ['owner', 'admin', 'member'] as const
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number]
export const INVITE_ROLES = ['admin', 'member'] as const
export const CURRENCIES = ['RUB', 'USD', 'EUR', 'KZT', 'BYN'] as const
export interface Workspace {
  id: string
  name: string
  description: string
  currency: string
  created_at: string
  organization: { id: string; name: string } | null
  /** the role of the signed-in person */
  role: WorkspaceRole
  members: number
}
/** POST /workspaces, PUT /workspace: 400 `Workspace name is required`, `Currency must be one of: RUB, USD, EUR, KZT, BYN`; the default currency is RUB. */
export const WorkspaceInput = z.object({ name: z.string(), description: z.string().nullish(), currency: z.string().nullish() })
export interface Member {
  id: string
  user_id: string
  name: string
  email: string
  handle: string
  role: WorkspaceRole
  joined_at: string
  /** the signed-in person */
  me: boolean
  /** the position (CRM-10, people) and its department, none when not set */
  position_id: string | null
  position: string | null
  department_id: string | null
  department: string | null
  hours_per_month: number
  /** minor units; null for a plain member, who does not see money */
  salary_minor: number | null
  /** the salary over the hours of a month (minor units, rounded down); null for a plain member */
  hour_cost_minor: number | null
}
/** GET /team/members/{id}: one member with the open tasks assigned to them (by name, e-mail or handle) and whether the viewer manages the team. */
export interface MemberDetail extends Member {
  open_tasks: number
  can_manage: boolean
}
/** A position of a department; `default_salary_minor` is null for a plain member. */
export interface Position {
  id: string
  department_id: string
  name: string
  members: number
  default_salary_minor: number | null
}
/** GET /team/departments: the departments with their positions; `payroll_minor` (the salaries of its people) is null for a plain member. */
export interface Department {
  id: string
  name: string
  created_at: string
  members: number
  payroll_minor: number | null
  positions: Position[]
}
/** POST /team/departments, PUT /team/departments/{id}: 400 `Department name is required` / `... no longer than 80 characters`, 409 `There is already a department with this name`. */
export const DepartmentInput = z.object({ name: z.string() })
/** POST /team/positions, PUT /team/positions/{id}: 404 `Department not found`, 409 `There is already a position with this name in the department`, 400 `Salary cannot be negative`. */
export const PositionInput = z.object({ department_id: z.string(), name: z.string(), default_salary_minor: z.number().int().nullish() })
/** PATCH /team/members/{id}: what is given changes; `position_id` "" = none; a member without a salary gets the default of a new position. */
export const MemberInput = z.object({ role: z.string().nullish(), position_id: z.string().nullish(), salary_minor: z.number().int().nullish(), hours_per_month: z.number().int().nullish() })
export interface Invite {
  id: string
  email: string
  role: WorkspaceRole
  created_at: string
}
/** GET /team */
export interface Team {
  members: Member[]
  invites: Invite[]
  role: WorkspaceRole
  can_manage: boolean
}
/** POST /team/invites -> 201 `{ status: "added" | "invited", email, role }`; 403 for a plain member, 409 `This person is already in the workspace` / `This address is already invited`. */
export const InviteInput = z.object({ email: z.string(), role: z.string().nullish() })

// --- sellers, orders, finance (money in minor units, the currency of the workspace) ------------------------------------------------------
export interface Seller {
  id: string
  name: string
  email: string
  phone: string
  /** 0..100 */
  commission_percent: number
  active: boolean
  orders: number
  /** the totals of its paid orders (paid, shipped, completed) */
  revenue_minor: number
  /** commission_percent of the revenue, rounded down */
  commission_minor: number
}
export const SellerInput = z.object({ name: z.string(), email: z.string().nullish(), phone: z.string().nullish(), commission_percent: z.number().nullish(), active: z.boolean().nullish() })
export const ORDER_STATUSES = ['new', 'confirmed', 'paid', 'shipped', 'completed', 'cancelled'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]
/** the statuses after the payment: they count as revenue */
export const PAID_STATUSES = ['paid', 'shipped', 'completed'] as const
export const OrderItem = z.object({ product_id: z.string().nullish(), name: z.string(), quantity: z.number().int(), unit_price: z.number() })
export type OrderItem = z.infer<typeof OrderItem>
export interface Order {
  id: string
  /** ORD-0001, per workspace */
  number: string
  status: OrderStatus
  currency: string
  items: OrderItem[]
  total_minor: number
  customer_id: string | null
  customer_name: string | null
  seller_id: string | null
  seller_name: string | null
  /** YYYY-MM-DD */
  ordered_on: string
  notes: string
  created_at: string
}
/** POST /orders, PUT /orders/{id}: 400 `An order needs at least one item`, `Every item needs a name`, `Quantity must be at least 1`, `Price must be a nonnegative number`;
 *  404 `Customer not found` / `Seller not found` / `Product not found` for an id outside the workspace. An order that reaches paid (or later) books its income once. */
export const OrderInput = z.object({
  customer_id: z.string().nullish(),
  seller_id: z.string().nullish(),
  status: z.string().nullish(),
  items: z.array(OrderItem),
  ordered_on: z.string().nullish(),
  notes: z.string().nullish(),
})
/** PATCH /orders/{id} */
export const OrderStatusInput = z.object({ status: z.string() })
export const FINANCE_KINDS = ['income', 'expense'] as const
export type FinanceKind = (typeof FINANCE_KINDS)[number]
export interface FinanceEntry {
  id: string
  kind: FinanceKind
  amount_minor: number
  currency: string
  category: string
  note: string
  /** YYYY-MM-DD */
  occurred_on: string
  order_id: string | null
}
export interface FinanceSummary {
  income_minor: number
  expense_minor: number
  balance_minor: number
  /** a blank category is `Other` */
  by_category: { kind: FinanceKind; category: string; amount_minor: number }[]
  /** `YYYY-MM`, oldest first */
  by_month: { month: string; income_minor: number; expense_minor: number }[]
}
/** GET /finance: newest first */
export interface Finance {
  currency: string
  summary: FinanceSummary
  entries: FinanceEntry[]
}
/** POST /finance/entries, PUT /finance/entries/{id}: `amount` in major units; 400 `Kind must be one of: income, expense`, `Amount must be a positive number`, `Date must be YYYY-MM-DD`. */
export const EntryInput = z.object({ kind: z.string(), amount: z.number(), category: z.string().nullish(), note: z.string().nullish(), occurred_on: z.string().nullish() })

// --- the support view of the internal admin (GET /admin/organizations[/{id}], the admin role) -----------------------------------------
export interface AdminOrganization {
  id: string
  name: string
  created_at: string
  owner: { id: string; name: string; email: string } | null
  workspaces: number
  members: number
}
export interface AdminOrganizationDetail {
  id: string
  name: string
  created_at: string
  owner: { id: string; name: string; email: string } | null
  workspaces: {
    id: string
    name: string
    description: string
    currency: string
    created_at: string
    members: { user_id: string; name: string; email: string; role: WorkspaceRole; joined_at: string }[]
    invites: { email: string; role: WorkspaceRole; created_at: string }[]
    counts: { key: string; label: string; count: number }[]
  }[]
}
