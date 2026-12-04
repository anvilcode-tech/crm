// Integrations of the workspace (/app/integrations): the address a site form sends its leads to, the Telegram bot, the webhooks, and the log of what was sent.
// Backend: backend/src/services/integrations.rs. Only an owner or an admin of the workspace sees the page.
import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { WEBHOOK_EVENTS, type Delivery, type Integrations as Data, type TelegramChat, type Webhook, type WebhookEvent } from '../../../shared/schemas'
import { Alert, Badge, Button, Card, CardContent, CardHeader, DeleteButton, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, Loading, LoadError, PageHeader, Select } from '../../components/ui/kit'
import { toastFail, toastOk } from '../../components/ui/toast'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { isDemo } from '../../core/mode'
import { canManage, useCurrentWorkspace } from '../../core/workspace'
import { fmtStamp } from '../wiki/format'

const EVENT_LABELS: Record<WebhookEvent, string> = { 'lead.created': 'A new lead', 'lead.stage_changed': 'A lead changed its stage', 'lead.updated': 'Another change of a lead' }
const CHANNELS: Record<Delivery['channel'], string> = { telegram: 'Telegram', email: 'E-mail', webhook: 'Webhook' }

/** For the pages only an owner or an admin of the workspace may open. */
export function ManagerOnly({ title, children }: { title: string; children: ReactNode }) {
  const { workspace, pending } = useCurrentWorkspace()
  if (pending) return <Loading what="workspace" />
  if (canManage(workspace)) return children
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title={tr('Only the owner or an admin of the workspace can do this')} />
    </>
  )
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toastOk('Copied')
  } catch (e) {
    toastFail('Select the text and copy it yourself', e)
  }
}
const CopyField = ({ id, label, value, description }: { id: string; label: string; value: string; description?: string }) => (
  <Field label={label} id={id} description={description}>
    <div className="crm-copy">
      <Input id={id} data-testid={id} readOnly value={value} onFocus={(e) => e.target.select()} />
      <Button type="button" variant="outline" onClick={() => void copy(value)}>{tr('Copy')}</Button>
    </div>
  </Field>
)

export function Integrations() {
  return <ManagerOnly title={tr('Integrations')}><Page /></ManagerOnly>
}

function Page() {
  const q = useCrm<Data>('/integrations', undefined, { refetchInterval: 10_000 })
  return (
    <>
      <PageHeader title={tr('Integrations')} description={tr('Leads from your site, messages to Telegram, and events for your other systems.')} />
      {isDemo() && <Alert>{tr('In the demo nothing leaves your browser: messages and webhook calls are only written to the log.')}</Alert>}
      {q.isPending ? <Loading what="integrations" /> : q.error ? <LoadError error={q.error} /> : (
        <div className="stack crm-settings">
          <SiteForm form={q.data.form} />
          <Telegram state={q.data.telegram} />
          <Webhooks rows={q.data.webhooks} />
          <Log rows={q.data.deliveries} />
        </div>
      )}
    </>
  )
}

function SiteForm({ form }: { form: Data['form'] }) {
  const reset = useAct(() => crm('POST', '/integrations/form/reset'), { ok: 'The form has a new address' })
  // the same request a site makes, so it works before the site is ready
  const test = useAct(
    async () => {
      const res = await fetch(new URL(form.url).pathname, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ name: tr('Test lead'), phone: '+1 555 0100', message: tr('Sent from the Integrations page') }) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
    },
    { ok: 'The test lead was sent' },
  )
  return (
    <Card data-testid="site-form">
      <CardHeader title={tr('Leads from a site form')} description={tr('Give this address to Tilda (Webhook), WordPress or any form. The fields name, phone, email, company and message are read; the others go into the note.')} />
      <CardContent>
        <CopyField id="form-url" label={tr('Address of the form')} value={form.url} description={tr('Whoever has the address can add leads, and nothing else.')} />
        <FormActions>
          <Button type="button" data-testid="form-test" loading={test.pending} onClick={() => test.run(undefined)}>{tr('Send a test lead')}</Button>
          <DeleteButton label={tr('Change the address')} confirm={tr('The old address stops working at once. Change it?')} pending={reset.pending} onConfirm={() => reset.run(undefined)} />
        </FormActions>
        {form.requests.length > 0 && (
          <ul className="crm-log" data-testid="form-requests">
            {form.requests.map((r) => (
              <li key={r.id} data-testid="form-request" data-result={r.result}>
                <Badge tone={r.result === 'new' ? 'success' : 'secondary'}>{r.result === 'new' ? tr('New lead') : tr('Repeated')}</Badge>
                <span className="crm-log-text">{r.lead_exists ? <Link to="/app/leads/$id" params={{ id: r.lead_id }}>{r.name}</Link> : r.name} · {r.source}</span>
                <time className="muted" dateTime={r.created_at}>{fmtStamp(r.created_at)}</time>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function Telegram({ state }: { state: Data['telegram'] }) {
  const [token, setToken] = useState('')
  const [chats, setChats] = useState<TelegramChat[] | null>(null)
  const [chat, setChat] = useState('')
  const save = useAct(() => crm('PUT', '/integrations/telegram', { token }), { ok: 'The bot is saved', quiet: true, done: () => (setToken(''), setChats(null)) })
  const find = useAct(() => crm<TelegramChat[]>('GET', '/integrations/telegram/chats'), { quiet: true, done: (r) => (setChats(r), setChat(r[0]?.id ?? '')) })
  const connect = useAct(() => crm('PUT', '/integrations/telegram/chat', chats?.find((c) => c.id === chat)), { ok: 'Telegram is connected', quiet: true, done: () => setChats(null) })
  const forget = useAct(() => crm('DELETE', '/integrations/telegram'), { ok: 'Telegram is disconnected' })
  return (
    <Card data-testid="telegram" data-connected={state.connected}>
      <CardHeader
        title={tr('Telegram')}
        description={tr('A rule writes to this chat, and whoever presses Take under the message becomes the owner of the lead.')}
        action={state.bot ? <Badge tone={state.error ? 'destructive' : state.connected ? 'success' : 'warning'}>{state.error ? tr('Error') : state.connected ? tr('Connected') : tr('Choose a chat')}</Badge> : undefined}
      />
      <CardContent>
        {state.error && <Alert tone="danger">{state.error}</Alert>}
        {!state.bot ? (
          <Form onSubmit={() => save.run(undefined)}>
            <Field label={tr('Token of the bot')} id="bot-token" description={tr('Write to @BotFather in Telegram, send /newbot and copy the token here.')}>
              <Input id="bot-token" data-testid="bot-token" type="password" autoComplete="off" required value={token} onChange={(e) => setToken(e.target.value)} />
            </Field>
            <FormError error={save.error} />
            <FormActions><Button type="submit" data-testid="bot-save" loading={save.pending}>{tr('Save')}</Button></FormActions>
          </Form>
        ) : (
          <>
            <p>{state.connected ? tr('The bot @{bot} writes to "{chat}".', { bot: state.bot, chat: state.chat }) : tr('Add @{bot} to the chat of your team and send /start there, then press Find the chat.', { bot: state.bot })}</p>
            {chats && chats.length === 0 && <Alert tone="warning">{tr('No chat yet. Send /start in the chat and try again.')}</Alert>}
            {chats && chats.length > 0 && (
              <Field label={tr('Chat')} id="bot-chat"><Select id="bot-chat" data-testid="bot-chat" value={chat} onChange={(e) => setChat(e.target.value)} options={chats.map((c) => ({ value: c.id, label: c.title }))} /></Field>
            )}
            <FormError error={find.error ?? connect.error} />
            <FormActions>
              {chats && chats.length > 0 && <Button type="button" data-testid="bot-connect" loading={connect.pending} onClick={() => connect.run(undefined)}>{tr('Connect')}</Button>}
              {!state.connected && <Button type="button" variant="outline" data-testid="bot-find" loading={find.pending} onClick={() => find.run(undefined)}>{tr('Find the chat')}</Button>}
              <DeleteButton label={tr('Disconnect')} confirm={tr('Disconnect Telegram? The token is deleted.')} pending={forget.pending} onConfirm={() => forget.run(undefined)} />
            </FormActions>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Webhooks({ rows }: { rows: Webhook[] }) {
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState<WebhookEvent[]>(['lead.created', 'lead.stage_changed'])
  const [made, setMade] = useState<Webhook | null>(null)
  const add = useAct(() => crm<Webhook>('POST', '/integrations/webhooks', { url, events }), { ok: 'Webhook added', quiet: true, done: (w) => (setMade(w), setUrl('')) })
  const toggle = useAct((w: Webhook) => crm('PUT', `/integrations/webhooks/${w.id}`, { url: w.url, events: w.events, enabled: !w.enabled }), { ok: 'Webhook updated' })
  const remove = useAct((id: string) => crm('DELETE', `/integrations/webhooks/${id}`), { ok: 'Webhook deleted' })
  return (
    <Card data-testid="webhooks">
      <CardHeader title={tr('Webhooks')} description={tr('The CRM sends an event as JSON to your address. A failed call is repeated 5 times in about 15 hours.')} />
      <CardContent>
        {rows.length > 0 && (
          <ul className="crm-log">
            {rows.map((w) => (
              <li key={w.id} data-testid="webhook" data-enabled={w.enabled}>
                <Badge tone={w.enabled ? 'success' : 'secondary'}>{w.enabled ? tr('Enabled') : tr('Disabled')}</Badge>
                <span className="crm-log-text">{w.url}<br /><small className="muted">{w.events.map((e) => tr(EVENT_LABELS[e])).join(', ')}</small></span>
                <span className="crm-log-actions">
                  <Button variant="outline" size="sm" disabled={toggle.pending} onClick={() => toggle.run(w)}>{w.enabled ? tr('Disable') : tr('Enable')}</Button>
                  <DeleteButton confirm={tr('Delete this webhook?')} pending={remove.pending} onConfirm={() => remove.run(w.id)} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {made?.secret && <CopyField id="webhook-secret" label={tr('Secret of the new webhook')} value={made.secret} description={tr('Shown only now. The header X-Crm-Signature is the HMAC SHA-256 of the body with this secret.')} />}
        <Form onSubmit={() => add.run(undefined)}>
          <FieldGroup>
            <Field label={tr('Address')} id="webhook-url"><Input id="webhook-url" data-testid="webhook-url" type="url" required placeholder="https://example.com/crm" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
            <fieldset className="crm-checks">
              <legend className="ui-field-label">{tr('Events')}</legend>
              {WEBHOOK_EVENTS.map((e) => (
                <label key={e}><input type="checkbox" data-testid={`webhook-${e}`} checked={events.includes(e)} onChange={(x) => setEvents(x.target.checked ? [...events, e] : events.filter((v) => v !== e))} /> {tr(EVENT_LABELS[e])}</label>
              ))}
            </fieldset>
          </FieldGroup>
          <FormError error={add.error} />
          <FormActions><Button type="submit" data-testid="webhook-add" loading={add.pending}>{tr('Add a webhook')}</Button></FormActions>
        </Form>
      </CardContent>
    </Card>
  )
}

function Log({ rows }: { rows: Delivery[] }) {
  return (
    <Card data-testid="deliveries">
      <CardHeader title={tr('What was sent')} description={rows.length ? undefined : tr('Nothing yet. Make a rule in Automation that writes to Telegram or by e-mail.')} />
      {rows.length > 0 && (
        <CardContent>
          <ul className="crm-log">
            {rows.map((d) => (
              <li key={d.id} data-testid="delivery" data-state={d.state}>
                <Badge tone={d.state === 'sent' ? 'success' : d.state === 'failed' ? 'destructive' : 'warning'}>{d.state === 'sent' ? tr('Sent') : d.state === 'failed' ? tr('Failed') : tr('Waiting')}</Badge>
                <span className="crm-log-text">{tr(CHANNELS[d.channel])}{d.target && ` · ${d.target}`}{d.error && <><br /><small className="muted">{tr(d.error)}{d.state === 'waiting' && ` · ${tr('next try {time}', { time: fmtStamp(d.next_at) })}`}</small></>}</span>
                <time className="muted" dateTime={d.created_at}>{fmtStamp(d.created_at)}</time>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  )
}
