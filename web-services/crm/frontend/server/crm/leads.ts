// Leads (legacy: crm/sales): the pipeline stages, the score and the reason of a closed deal.
import { Hono } from 'hono'
import { LEAD_STAGES, LeadCreate, LeadPatch, LeadReplace, type Lead } from '../../shared/schemas'
import type { Env } from '../app'
import { onLead } from './engine'
import { body, chars, fail, looseEmail, notFound, nowIso, orNull, trim, unreadable, type C } from './util'

export const leads = new Hono<Env>()

/** Name and company are required, and a way to answer: an address, or at least a phone. */
function identity(name: string, company: string, email: string, phone: string): { name: string; company: string; email: string } | string {
  const [n, co, em] = [trim(name), trim(company), trim(email)]
  if (!n) return 'Name is required'
  if (!co) return 'Company is required'
  if (!(em === '' && phone) && !looseEmail(em)) return 'A valid email address is required'
  return { name: n, company: co, email: em }
}

function extras(phone: string, owner: string, note: string): { phone: string; owner: string; note: string } | string {
  if (chars(phone) > 40) return 'Phone must be 40 characters or fewer'
  if (chars(owner) > 200) return 'Owner must be 200 characters or fewer'
  if (chars(note) > 10_000) return 'Note must be 10000 characters or fewer'
  return { phone, owner, note }
}

/** Validates status, score and reason; the reason is kept only for Won or Lost. A score outside 0..255 is a body that cannot be read (the legacy `u8`). */
function outcome(c: C, status: string, score: number, reason: string | null | undefined): { status: Lead['status']; reason: string | null } | Response {
  if (score < 0 || score > 255) return unreadable(c)
  const s = trim(status)
  if (!(LEAD_STAGES as readonly string[]).includes(s)) return fail(c, 400, `Status must be one of: ${LEAD_STAGES.join(', ')}`)
  if (score > 100) return fail(c, 400, 'Qualification score must be between 0 and 100')
  const r = orNull(reason)
  const closed = s === 'Won' || s === 'Lost'
  if (closed && !r) return fail(c, 400, 'A reason is required for Won or Lost leads')
  return { status: s as Lead['status'], reason: closed ? r : null }
}

leads.get('/', async (c) => c.json(await c.var.repo.all('leads')))

leads.post('/', body(LeadCreate), async (c) => {
  const input = c.req.valid('json')
  const ex = extras(trim(input.phone), trim(input.owner), trim(input.note))
  if (typeof ex === 'string') return fail(c, 400, ex)
  const ok = identity(input.name, input.company, input.email, ex.phone)
  if (typeof ok === 'string') return fail(c, 400, ok)
  const row = await c.var.repo.insert('leads', 'lead', { ...ok, ...ex, status: 'New', qualification_score: 0, outcome_reason: null, source: '', created_at: nowIso() })
  await onLead(c.var.repo, null, row)
  return c.json(row, 201)
})

leads.get('/:id', async (c) => {
  const row = await c.var.repo.get('leads', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Lead')
})

leads.put('/:id', body(LeadReplace), async (c) => {
  const input = c.req.valid('json')
  const old = await c.var.repo.get('leads', c.req.param('id'))
  if (!old) return notFound(c, 'Lead')
  const ex = extras(input.phone == null ? old.phone : trim(input.phone), input.owner == null ? old.owner : trim(input.owner), input.note == null ? old.note : trim(input.note))
  if (typeof ex === 'string') return fail(c, 400, ex)
  const ok = identity(input.name, input.company, input.email, ex.phone)
  if (typeof ok === 'string') return fail(c, 400, ok)
  const out = outcome(c, input.status, input.qualification_score, input.outcome_reason)
  if (out instanceof Response) return out
  const row = await c.var.repo.update('leads', c.req.param('id'), { ...ok, ...ex, status: out.status, qualification_score: input.qualification_score, outcome_reason: out.reason })
  if (!row) return notFound(c, 'Lead')
  await onLead(c.var.repo, old, row)
  return c.json(row)
})

leads.patch('/:id', body(LeadPatch), async (c) => {
  const input = c.req.valid('json')
  const out = outcome(c, input.status, input.qualification_score, input.outcome_reason)
  if (out instanceof Response) return out
  const before = await c.var.repo.get('leads', c.req.param('id'))
  const old = before && { ...before }
  const row = await c.var.repo.update('leads', c.req.param('id'), { status: out.status, qualification_score: input.qualification_score, outcome_reason: out.reason })
  if (!row || !old) return notFound(c, 'Lead')
  await onLead(c.var.repo, old, row)
  return c.json(row)
})

leads.delete('/:id', async (c) => ((await c.var.repo.remove('leads', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Lead')))
