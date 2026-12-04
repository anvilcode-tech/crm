// Import and export of a workspace (backend/src/services/exchange.rs).
import { Hono } from 'hono'
import { IMPORT_KINDS, IMPORT_MAX_ROWS, ImportInput, LEAD_STAGES, type ImportKind, type ImportResult, type ImportRow, type Lead } from '../../shared/schemas'
import type { Env } from '../app'
import { CRM_TABLES } from '../db/store'
import { digits } from './integrations'
import { body, fail, isYmd, nowIso, trim, validEmail } from './util'
import { canManage, notManager } from './workspaces'

export const exchange = new Hono<Env>()
exchange.use('/:what{import|export}/*', async (c, next) => (canManage(c.var.scope!) ? next() : notManager(c)))

const keys = (kind: ImportKind, r: { name: string; email: string; phone?: string }) => [
  ...(trim(r.email) ? [`e:${trim(r.email).toLowerCase()}`] : []),
  ...(digits(r.phone ?? '') ? [`p:${digits(r.phone ?? '')}`] : []),
  ...(kind === 'customers' && trim(r.name) ? [`n:${trim(r.name).toLowerCase()}`] : []),
]
function wrong(kind: ImportKind, r: ImportRow, seen: Set<string>): string | null {
  if (!trim(r.name)) return 'No name'
  if (trim(r.email) && !validEmail(trim(r.email))) return 'The e-mail is wrong'
  if (kind === 'contacts' && !trim(r.email)) return 'No e-mail'
  if (kind === 'leads' && !trim(r.email) && !trim(r.phone)) return 'No phone and no e-mail'
  if (kind === 'leads' && trim(r.status) && !(LEAD_STAGES as readonly string[]).includes(trim(r.status))) return 'Unknown stage'
  if (trim(r.created) && !isYmd(trim(r.created))) return 'The date is wrong'
  return keys(kind, r).some((k) => seen.has(k)) ? 'Already there' : null
}

exchange.post('/import/:kind', body(ImportInput), async (c) => {
  const kind = c.req.param('kind') as ImportKind
  if (!IMPORT_KINDS.includes(kind)) return fail(c, 404, 'not found')
  const { rows } = c.req.valid('json')
  if (!rows.length) return fail(c, 400, 'The file has no rows')
  if (rows.length > IMPORT_MAX_ROWS) return fail(c, 400, 'A file can have 5000 rows at most')
  const repo = c.var.repo
  const seen = new Set((await repo.all(kind)).flatMap((r) => keys(kind, kind === 'contacts' ? { name: r.name, email: r.email } : { name: r.name, email: r.email, phone: (r as { phone?: string }).phone })))
  const out: ImportResult = { created: 0, skipped: [] }
  for (const [i, r] of rows.entries()) {
    const reason = wrong(kind, r, seen)
    if (reason) {
      out.skipped.push({ row: i + 1, name: trim(r.name).slice(0, 100), reason })
      continue
    }
    keys(kind, r).forEach((k) => seen.add(k))
    const [name, email, phone, note] = [trim(r.name).slice(0, 200), trim(r.email), trim(r.phone).slice(0, 40), trim(r.note).slice(0, 10_000)]
    if (kind === 'leads') {
      const status = (trim(r.status) || 'New') as Lead['status']
      const lead = await repo.insert('leads', 'lead', { name, email, phone, note, company: trim(r.company) || name, status, qualification_score: 0, outcome_reason: status === 'Won' || status === 'Lost' ? 'Import' : null, source: 'import', owner: trim(r.owner), created_at: trim(r.created) ? `${trim(r.created)}T00:00:00.000Z` : nowIso() })
      // history only: the rules do not answer an import
      await repo.insert('lead_events', 'event', { created_at: nowIso(), kind: 'lead.created', lead_id: lead.id, before: null, after: lead })
    } else if (kind === 'contacts') await repo.insert('contacts', 'contact', { name, email, company: trim(r.company), title: trim(r.title) })
    else await repo.insert('customers', 'customer', { name, email, phone, notes: note, industry: '', website: '' })
    out.created++
  }
  return c.json(out)
})

const SECRET = ['integrations', 'webhooks', 'deliveries', 'form_requests', 'notifications']
exchange.get('/export', async (c) => {
  if (!canManage(c.var.scope!)) return notManager(c)
  const w = c.var.scope!.workspace
  const out: Record<string, unknown> = { format: 'anvilcode-crm/1', exported_at: nowIso(), workspace: { name: w.name, description: w.description, currency: w.currency } }
  for (const t of CRM_TABLES) if (!SECRET.includes(t)) out[t === 'lead_events' ? 'lead_history' : t] = await c.var.repo.all(t)
  return c.json(out)
})

const COLUMNS: Record<string, string[]> = {
  leads: ['id', 'name', 'company', 'email', 'phone', 'status', 'qualification_score', 'outcome_reason', 'source', 'owner', 'note', 'created_at'],
  contacts: ['id', 'name', 'email', 'company', 'title'],
  customers: ['id', 'name', 'industry', 'website', 'email', 'phone', 'notes'],
  tasks: ['id', 'title', 'description', 'due_date', 'priority', 'assignee', 'status'],
  'lead-history': ['created_at', 'kind', 'lead_id', 'lead', 'stage_before', 'stage_after', 'owner_after'],
}
/** A text that a spreadsheet would run as a formula gets an apostrophe; a phone (`+7 900 ...`) stays as it is. */
function cell(v: unknown): string {
  if (v == null) return ''
  let s = String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^\+[\d ()-]*$/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}
exchange.get('/export/:kind', async (c) => {
  const kind = c.req.param('kind')
  const cols = Object.hasOwn(COLUMNS, kind) ? COLUMNS[kind]! : null
  if (!cols) return fail(c, 404, 'not found')
  const rows: object[] =
    kind === 'lead-history'
      ? (await c.var.repo.all('lead_events')).map((e) => ({ created_at: e.created_at, kind: e.kind, lead_id: e.lead_id, lead: e.after.name, stage_before: e.before?.status, stage_after: e.after.status, owner_after: e.after.owner }))
      : await c.var.repo.all(kind as 'leads')
  const text = '﻿' + [cols.join(','), ...rows.map((r) => cols.map((k) => cell((r as Record<string, unknown>)[k])).join(','))].join('\r\n') + '\r\n'
  return c.body(text, 200, { 'content-type': 'text/csv; charset=utf-8' })
})
