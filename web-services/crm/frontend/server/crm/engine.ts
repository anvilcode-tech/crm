// The automation of the in-page backend: the same rules as backend/src/services/engine.rs, run right after the change (there is no worker in a page). Messages and webhook calls are
// only written to the log as sent: a page has no way to reach Telegram, a mailbox or another server. The rule "nobody changed it for N days" needs a worker, so it does not run here.
import type { AutomationRule, Lead } from '../../shared/schemas'
import type { Repo } from '../db/repo'
import type { LeadEvent } from '../db/store'
import { nowIso } from './util'

/** From this many rules in a row on an event is history only: two rules cannot call each other for ever. */
const MAX_DEPTH = 5

export function holds(c: AutomationRule['condition'], lead: Lead): boolean {
  if (c.field === 'always') return true
  if (c.field === 'lead_status') return c.operator === 'equals' ? lead.status === c.value : c.operator === 'not_equals' ? lead.status !== c.value : false
  const [score, want] = [lead.qualification_score, Number(c.value)]
  return c.operator === 'equals' ? score === want : c.operator === 'not_equals' ? score !== want : c.operator === 'greater_than' ? score > want : score < want
}

function answers(r: AutomationRule, e: Pick<LeadEvent, 'kind' | 'before' | 'after'>): boolean {
  const now = holds(r.condition, e.after)
  if (r.trigger === 'lead_created') return e.kind === 'lead.created' && now
  if (r.trigger === 'stage_changed') return e.kind === 'lead.stage_changed' && now
  // "lead changed": when the condition starts to hold, so a rule does not repeat itself on every later edit
  return r.trigger === 'lead_changed' && now && (r.condition.field === 'always' || !e.before || !holds(r.condition, e.before))
}

/** `{name}`, `{company}`, `{phone}`, `{email}`, `{stage}`, `{owner}`, `{note}` of a message. */
export const fill = (text: string, l: Lead) => text.replace(/\{(name|company|phone|email|stage|owner|note)\}/g, (_, k: string) => (k === 'stage' ? l.status : l[k as 'name']))
export const contactLine = (l: Lead) => [l.name, l.company === l.name ? '' : l.company, l.phone, l.email].filter(Boolean).join(', ')

const same = (a: Lead, b: Lead) => (Object.keys(b) as (keyof Lead)[]).every((k) => a[k] === b[k])
const sent = (repo: Repo, channel: 'telegram' | 'email' | 'webhook', target: string) => repo.insert('deliveries', 'delivery', { created_at: nowIso(), channel, target, state: 'sent', attempts: 1, next_at: nowIso(), error: '' })

/** A lead was made (`before` is null) or changed: the history, the webhooks, the rules. */
export async function onLead(repo: Repo, before: Lead | null, after: Lead, depth = 0): Promise<void> {
  if (before && same(before, after)) return
  const kind = !before ? 'lead.created' : before.status !== after.status ? 'lead.stage_changed' : 'lead.updated'
  await repo.insert('lead_events', 'event', { created_at: nowIso(), kind, lead_id: after.id, before, after })
  if (depth >= MAX_DEPTH) return
  for (const w of await repo.all('webhooks')) if (w.enabled && w.events.includes(kind)) await sent(repo, 'webhook', w.url)
  for (const r of await repo.all('rules')) if (r.enabled && answers(r, { kind, before, after })) await act(repo, r, after.id, depth)
}

async function act(repo: Repo, rule: AutomationRule, leadId: string, depth: number): Promise<void> {
  const lead = await repo.get('leads', leadId)
  if (!lead) return
  const log = (ok: boolean, detail: string) => repo.insert('rule_runs', 'run', { created_at: nowIso(), rule_id: rule.id, lead_id: lead.id, lead_name: lead.name, ok, detail })
  const change = async (set: Partial<Lead>, detail: string) => {
    const next = await repo.update('leads', lead.id, set)
    await log(true, detail)
    if (next) await onLead(repo, lead, next, depth + 1)
  }
  const value = rule.action.value
  switch (rule.action.kind) {
    case 'set_lead_status': {
      if (lead.status === value) return void (await log(true, 'Already in this stage'))
      const closed = value === 'Won' || value === 'Lost'
      return change({ status: value as Lead['status'], outcome_reason: closed ? (lead.outcome_reason ?? `Automation: ${rule.name}`) : null }, 'Stage changed')
    }
    case 'assign_owner':
      if (lead.owner === value) return void (await log(true, 'Already the owner'))
      return change({ owner: value }, 'Owner assigned')
    case 'create_task':
      await repo.insert('tasks', 't', { title: value, description: contactLine(lead), due_date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), priority: 'medium', assignee: lead.owner || null, status: 'todo' })
      return void (await log(true, 'Task created'))
    case 'notify_telegram': {
      const bot = (await repo.all('integrations'))[0]
      if (!bot?.telegram_chat) return void (await log(false, 'Telegram is not connected'))
      await sent(repo, 'telegram', '')
      return void (await log(true, 'Telegram message queued'))
    }
    case 'notify_email':
      await sent(repo, 'email', value)
      return void (await log(true, 'E-mail queued'))
  }
}
