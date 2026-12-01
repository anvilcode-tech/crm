// The support desk (legacy: crm/support) and the automation rules (crm/automation: stored and switched, nothing runs them).
import { Hono } from 'hono'
import { RuleInput, TICKET_PRIORITIES, TICKET_STATUSES, TicketCreate, TicketPatch, TicketReplace, type AutomationRule, type Ticket } from '../../shared/schemas'
import type { Env } from '../app'
import { body, chars, fail, notFound, trim, type C } from './util'

export const support = new Hono<Env>()
export const automation = new Hono<Env>()

const MAX_TITLE_CHARS = 120
const MAX_DESCRIPTION_CHARS = 10_000

function ticketFields(c: C, input: { title: string; description: string; priority: string }): { title: string; description: string; priority: Ticket['priority'] } | Response {
  const title = trim(input.title)
  if (!title) return fail(c, 400, 'Title is required')
  if (chars(title) > MAX_TITLE_CHARS) return fail(c, 400, `Title must be no longer than ${MAX_TITLE_CHARS} characters`)
  const description = trim(input.description)
  if (!description) return fail(c, 400, 'Description is required')
  if (chars(description) > MAX_DESCRIPTION_CHARS) return fail(c, 400, `Description must be no longer than ${MAX_DESCRIPTION_CHARS} characters`)
  const priority = trim(input.priority).toLowerCase()
  if (!(TICKET_PRIORITIES as readonly string[]).includes(priority)) return fail(c, 400, `Priority must be one of: ${TICKET_PRIORITIES.join(', ')}`)
  return { title, description, priority: priority as Ticket['priority'] }
}
function ticketStatus(c: C, status: string): Ticket['status'] | Response {
  const s = trim(status).toLowerCase()
  if (!(TICKET_STATUSES as readonly string[]).includes(s)) return fail(c, 400, `Status must be one of: ${TICKET_STATUSES.join(', ')}`)
  return s as Ticket['status']
}

support.get('/', async (c) => c.json(await c.var.repo.all('tickets')))

support.post('/', body(TicketCreate), async (c) => {
  const f = ticketFields(c, c.req.valid('json'))
  if (f instanceof Response) return f
  return c.json(await c.var.repo.insert('tickets', 'ticket', { ...f, status: 'open' }), 201)
})

support.get('/:id', async (c) => {
  const row = await c.var.repo.get('tickets', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Support ticket')
})

support.put('/:id', body(TicketReplace), async (c) => {
  const input = c.req.valid('json')
  const f = ticketFields(c, input)
  if (f instanceof Response) return f
  const status = ticketStatus(c, input.status)
  if (status instanceof Response) return status
  const row = await c.var.repo.update('tickets', c.req.param('id'), { ...f, status })
  return row ? c.json(row) : notFound(c, 'Support ticket')
})

support.patch('/:id', body(TicketPatch), async (c) => {
  const status = ticketStatus(c, c.req.valid('json').status)
  if (status instanceof Response) return status
  const row = await c.var.repo.update('tickets', c.req.param('id'), { status })
  return row ? c.json(row) : notFound(c, 'Support ticket')
})

support.delete('/:id', async (c) => ((await c.var.repo.remove('tickets', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Support ticket')))

// --- automation rules ---------------------------------------------------------------------------------------------------------------------
const LEAD_STATUSES = ['New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost']
const statusText = `Lead status must be one of: ${LEAD_STATUSES.join(', ')}`

/** The checks of a rule body, in the order of the legacy service; the error is the text of the 400. */
function ruleFields(input: { name: string; condition: AutomationRule['condition']; action: AutomationRule['action'] }): Pick<AutomationRule, 'name' | 'condition' | 'action'> | string {
  const name = trim(input.name)
  if (!name) return 'Rule name is required'
  if (chars(name) > 120) return 'Rule name must be 120 characters or fewer'
  const value = trim(input.condition.value)
  if (!value) return 'Condition value is required'
  if (chars(value) > 200) return 'Condition value must be 200 characters or fewer'
  const { field, operator } = input.condition
  if (field === 'lead_status') {
    if (operator !== 'equals' && operator !== 'not_equals') return 'Lead status supports only equals and not_equals'
    if (!LEAD_STATUSES.includes(value)) return statusText
  } else {
    const score = /^\d+$/.test(value) ? Number(value) : NaN
    if (!(score >= 0 && score <= 100)) return 'Qualification score must be an integer from 0 to 100'
  }
  const actionValue = trim(input.action.value)
  if (!actionValue) return 'Action value is required'
  if (input.action.kind === 'set_lead_status') {
    if (!LEAD_STATUSES.includes(actionValue)) return statusText
  } else if (chars(actionValue) > 200) return 'Action value must be 200 characters or fewer'
  return { name, condition: { field, operator, value }, action: { kind: input.action.kind, value: actionValue } }
}

const lower = (s: string) => s.toLowerCase()
automation.get('/', async (c) => c.json((await c.var.repo.all('rules')).sort((a, b) => (lower(a.name) < lower(b.name) ? -1 : lower(a.name) > lower(b.name) ? 1 : a.id < b.id ? -1 : 1))))

automation.post('/', body(RuleInput), async (c) => {
  const f = ruleFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  return c.json(await c.var.repo.insert('rules', 'rule', { ...f, enabled: false }), 201)
})

automation.get('/:id', async (c) => {
  const row = await c.var.repo.get('rules', c.req.param('id'))
  return row ? c.json(row) : notFound(c, 'Automation rule')
})

/** Edits name, condition and action; the rule keeps its enabled state. */
automation.put('/:id', body(RuleInput), async (c) => {
  const f = ruleFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('rules', c.req.param('id'), f)
  return row ? c.json(row) : notFound(c, 'Automation rule')
})

automation.delete('/:id', async (c) => ((await c.var.repo.remove('rules', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Automation rule')))

for (const [verb, enabled] of [['enable', true], ['disable', false]] as const) {
  automation.post(`/:id/${verb}`, async (c) => {
    const row = await c.var.repo.update('rules', c.req.param('id'), { enabled })
    return row ? c.json(row) : notFound(c, 'Automation rule')
  })
}
