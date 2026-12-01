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
}
/** POST /leads: a new lead is `New` with score 0. */
export const LeadCreate = z.object({ name: z.string(), company: z.string(), email: z.string() })
/** PUT /leads/{id}: every editable field. */
export const LeadReplace = z.object({ name: z.string(), company: z.string(), email: z.string(), status: z.string(), qualification_score: z.number().int(), outcome_reason: z.string().nullish() })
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

export interface Account {
  id: string
  name: string
  industry: string
  website: string
  phone: string
}
export const AccountInput = z.object({ name: z.string(), industry: z.string().nullish(), website: z.string().nullish(), phone: z.string().nullish() })
export interface AccountContact {
  id: string
  account_id: string
  name: string
  email: string
  title: string
  phone: string
}
export const AccountContactInput = z.object({ name: z.string(), email: z.string(), title: z.string().nullish(), phone: z.string().nullish() })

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

// --- automation rules (stored and switched; nothing runs them, as in the legacy service) -------------------------------------------------------
export const CONDITION_FIELDS = ['lead_status', 'qualification_score'] as const
export const COMPARISON_OPERATORS = ['equals', 'not_equals', 'greater_than', 'less_than'] as const
export const ACTION_KINDS = ['set_lead_status', 'assign_owner', 'create_task'] as const
export interface AutomationRule {
  id: string
  name: string
  condition: { field: (typeof CONDITION_FIELDS)[number]; operator: (typeof COMPARISON_OPERATORS)[number]; value: string }
  action: { kind: (typeof ACTION_KINDS)[number]; value: string }
  /** a new rule is disabled */
  enabled: boolean
}
/** POST /automation and PUT /automation/{id} (a replace keeps `enabled`; `POST /automation/{id}/enable|disable` switches it). An unknown field or operator is a 422. */
export const RuleInput = z.object({
  name: z.string(),
  condition: z.object({ field: z.enum(CONDITION_FIELDS), operator: z.enum(COMPARISON_OPERATORS), value: z.string() }),
  action: z.object({ kind: z.enum(ACTION_KINDS), value: z.string() }),
})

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
  open_tickets: number
  leads_by_status: Count[]
  /** the last 6 tasks created, newest first */
  recent_tasks: { id: string; title: string; status: TaskStatus }[]
}
/** GET /stats (the admin page "Workspace data"): the records of every collection. */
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
