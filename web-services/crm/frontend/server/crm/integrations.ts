// The integrations of a workspace (backend/src/services/integrations.rs): the address of the site forms, the Telegram bot, the webhooks and the log. In a page the bot is pretended: any
// well shaped token is taken and one chat is found.
import { Hono } from 'hono'
import { BotInput, ChatInput, WEBHOOK_EVENTS, WebhookInput, type Integrations, type Lead, type Webhook, type WebhookEvent } from '../../shared/schemas'
import type { Env } from '../app'
import { createRepo, type Repo } from '../db/repo'
import { store, type IntegrationRow } from '../db/store'
import { onLead } from './engine'
import { body, fail, notFound, nowIso, trim, uuid, validEmail, type C } from './util'
import { canManage, notManager } from './workspaces'

export const integrations = new Hono<Env>()
/** The public address, outside of the session: `/api/hooks/leads/:key`. */
export const hooks = new Hono<Env>()

const newKey = () => (uuid() + uuid()).replaceAll('-', '')
const newest = <T extends { id: string }>(rows: T[], max: number) => rows.slice(-max).reverse()

integrations.use('/integrations/*', async (c, next) => (canManage(c.var.scope!) ? next() : notManager(c)))

async function row(repo: Repo): Promise<IntegrationRow> {
  return (await repo.all('integrations'))[0] ?? (await repo.insert('integrations', 'integration', { form_key: newKey(), telegram_bot: '', telegram_chat: '' }))
}

async function view(c: C): Promise<Integrations> {
  const repo = c.var.repo
  const r = await row(repo)
  const leads = new Set((await repo.all('leads')).map((l) => l.id))
  return {
    form: { url: `${new URL(c.req.url).origin}/api/hooks/leads/${r.form_key}`, requests: newest(await repo.all('form_requests'), 20).map((f) => ({ ...f, lead_exists: leads.has(f.lead_id) })) },
    telegram: { bot: r.telegram_bot, chat: r.telegram_chat, connected: !!r.telegram_bot && !!r.telegram_chat, error: '' },
    webhooks: (await repo.all('webhooks')).map(({ secret: _, ...w }) => w),
    deliveries: newest(await repo.all('deliveries'), 50),
  }
}

integrations.get('/integrations', async (c) => c.json(await view(c)))
integrations.post('/integrations/form/reset', async (c) => {
  const r = await row(c.var.repo)
  await c.var.repo.update('integrations', r.id, { form_key: newKey() })
  return c.json(await view(c))
})
integrations.put('/integrations/telegram', body(BotInput), async (c) => {
  if (!/^\d+:[\w-]{20,}$/.test(trim(c.req.valid('json').token))) return fail(c, 400, 'This is not a token of a Telegram bot')
  const r = await row(c.var.repo)
  await c.var.repo.update('integrations', r.id, { telegram_bot: 'demo_crm_bot', telegram_chat: '' })
  return c.json(await view(c))
})
integrations.delete('/integrations/telegram', async (c) => {
  const r = await row(c.var.repo)
  await c.var.repo.update('integrations', r.id, { telegram_bot: '', telegram_chat: '' })
  return c.json(await view(c))
})
integrations.get('/integrations/telegram/chats', async (c) => ((await row(c.var.repo)).telegram_bot ? c.json([{ id: '-100', title: 'Sales team' }]) : fail(c, 400, 'Save the token of the bot first')))
integrations.put('/integrations/telegram/chat', body(ChatInput), async (c) => {
  const input = c.req.valid('json')
  if (!/^-?\d+$/.test(trim(input.id))) return fail(c, 400, 'Choose a chat')
  const r = await row(c.var.repo)
  if (!r.telegram_bot) return fail(c, 400, 'Save the token of the bot first')
  await c.var.repo.update('integrations', r.id, { telegram_chat: trim(input.title).slice(0, 200) })
  return c.json(await view(c))
})

function webhookFields(input: { url: string; events: string[] }): Pick<Webhook, 'url' | 'events'> | string {
  let url: URL
  try {
    url = new URL(trim(input.url))
  } catch {
    return 'Enter a full address: https://...'
  }
  if (url.protocol !== 'https:' || url.username || url.password) return 'Enter a full address: https://...'
  const events = WEBHOOK_EVENTS.filter((e) => input.events.includes(e)) as WebhookEvent[]
  return events.length ? { url: url.href, events } : 'Choose at least one event'
}
integrations.post('/integrations/webhooks', body(WebhookInput), async (c) => {
  const f = webhookFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  if ((await c.var.repo.all('webhooks')).length >= 10) return fail(c, 400, 'A workspace can have 10 webhooks')
  return c.json(await c.var.repo.insert('webhooks', 'webhook', { ...f, enabled: true, secret: newKey() }), 201)
})
integrations.put('/integrations/webhooks/:id', body(WebhookInput), async (c) => {
  const input = c.req.valid('json')
  const f = webhookFields(input)
  if (typeof f === 'string') return fail(c, 400, f)
  const saved = await c.var.repo.update('webhooks', c.req.param('id'), { ...f, ...(input.enabled == null ? {} : { enabled: input.enabled }) })
  if (!saved) return notFound(c, 'Webhook')
  const { secret: _, ...out } = saved
  return c.json(out)
})
integrations.delete('/integrations/webhooks/:id', async (c) => ((await c.var.repo.remove('webhooks', c.req.param('id'))) ? c.body(null, 204) : notFound(c, 'Webhook')))

integrations.get('/automation-runs', async (c) => {
  const names = new Map((await c.var.repo.all('rules')).map((r) => [r.id, r.name]))
  const leads = new Set((await c.var.repo.all('leads')).map((l) => l.id))
  return c.json(newest((await c.var.repo.all('rule_runs')).filter((r) => names.has(r.rule_id)), 100).map((r) => ({ ...r, rule_name: names.get(r.rule_id)!, lead_exists: leads.has(r.lead_id) })))
})

// --- leads from a site form ---------------------------------------------------------------------------------------------------------------
const SLOTS: Record<string, 'name' | 'phone' | 'email' | 'company' | 'note'> = {
  name: 'name', fullname: 'name', firstname: 'name', fio: 'name', phone: 'phone', tel: 'phone', telephone: 'phone', mobile: 'phone', email: 'email', mail: 'email',
  company: 'company', organization: 'company', message: 'note', comment: 'note', comments: 'note', note: 'note', text: 'note', textarea: 'note',
}
const ABOUT_THE_FORM = ['formid', 'formname', 'tranid', 'cookies', 'test']
export const digits = (phone: string) => phone.replace(/\D/g, '').replace(/^8(\d{10})$/, '7$1')

hooks.post('/leads/:key', async (c) => {
  const found = store.tables.integrations.find((r) => r.form_key === c.req.param('key'))
  const json = (c.req.header('content-type') ?? '').startsWith('application/json')
  const data = (json ? await c.req.json().catch(() => null) : await c.req.parseBody()) as Record<string, unknown> | null
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(c, 422, 'invalid body')
  const fields = Object.entries(data).filter(([, v]) => v != null).map(([k, v]) => [k, trim(typeof v === 'string' ? v : JSON.stringify(v))] as const)
  if (fields.length === 1 && fields[0]![0] === 'test' && fields[0]![1] === 'test') return c.text('ok')
  if (!found) return fail(c, 404, 'not found')
  const l = { name: '', phone: '', email: '', company: '', note: '' }
  const rest: string[] = []
  for (const [key, value] of fields) {
    const plain = key.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^your/, '')
    if (!value || ABOUT_THE_FORM.includes(plain)) continue
    const slot = SLOTS[plain]
    if (slot && !l[slot]) l[slot] = value
    else rest.push(`${key}: ${value}`)
  }
  if (l.email && !validEmail(l.email)) (rest.push(`email: ${l.email}`), (l.email = ''))
  l.note = [l.note, rest.join('\n')].filter(Boolean).join('\n\n')
  if (!l.phone && !l.email) return fail(c, 400, 'A phone or an e-mail is required')
  l.name ||= l.phone || l.email
  const repo = createRepo(c.var.ctx, found.workspace_id)
  const source = (c.req.header('origin') ?? c.req.header('referer') ?? '').replace(/^https?:\/\//, '').split(/[/?]/)[0] || 'form'
  const open = (await repo.all('leads')).filter((x) => x.status !== 'Won' && x.status !== 'Lost')
  const old = open.reverse().find((x) => (l.email && x.email.toLowerCase() === l.email.toLowerCase()) || (digits(l.phone) && digits(x.phone) === digits(l.phone)))
  let lead: Lead
  if (old) {
    const added = `--- ${nowIso().slice(0, 16).replace('T', ' ')} UTC ${source}\n${l.note}`.trim()
    lead = (await repo.update('leads', old.id, { note: [old.note, added].filter(Boolean).join('\n\n').slice(-10_000), phone: old.phone || l.phone, email: old.email || l.email }))!
  } else lead = await repo.insert('leads', 'lead', { ...l, company: l.company || l.name, status: 'New', qualification_score: 0, outcome_reason: null, source, owner: '', created_at: nowIso() })
  const result = old ? 'repeated' : 'new'
  await repo.insert('form_requests', 'request', { created_at: nowIso(), source, name: l.name, result, lead_id: lead.id })
  await onLead(repo, old ?? null, lead)
  return c.json({ ok: true, result })
})
