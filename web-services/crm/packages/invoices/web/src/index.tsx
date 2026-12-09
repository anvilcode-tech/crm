/**
 * @anvilcrm/invoices: the UI half of the invoices package. Its own sidebar section "Invoices": the list (`/app/invoices`: what is owed, what is overdue, what
 * came in this month; overdue first), a new invoice (`/app/invoices/new`), one invoice (`/app/invoices/$id`: the printable invoice, send, payments, void) and
 * its edit page while it is a draft. A dashboard widget lists the overdue invoices. Another module links here with
 * `/app/invoices?link_kind=contacts.company&link_id=<id>` (the invoices of that record) or the same on `/new` (a new invoice to it, `customer` and `email`
 * prefill the form). A new invoice may be linked to any record of the registry (`RecordPicker` of the web SDK).
 * It imports nothing but `@anvilcrm/web-sdk`.
 */
import {
  api,
  Button,
  buttonClass,
  Card,
  defineModule,
  Empty,
  ErrorText,
  Field,
  formatDate,
  getLang,
  Input,
  Link,
  Page,
  RecordLink,
  RecordPicker,
  type RecordProps,
  Select,
  Stat,
  StatGrid,
  Table,
  tr,
  useCan,
  useMutation,
  useNavigate,
  useParams,
  useQuery,
  useQueryClient,
  useRecord,
  useShell,
} from '@anvilcrm/web-sdk'
import { type FormEvent, useState } from 'react'

import { ru } from './ru.ts'

// --- the data -----------------------------------------------------------------------------------------------------------------------------------------------

type Status = 'draft' | 'sent' | 'paid' | 'void'
const STATUS_LABEL: Record<Status, string> = { draft: 'Draft', sent: 'Sent', paid: 'Paid', void: 'Void' }
const FILTERS = ['', 'overdue', 'open', 'draft', 'paid', 'void'] as const
const FILTER_LABEL: Record<(typeof FILTERS)[number], string> = { '': 'All', overdue: 'Overdue', open: 'Awaiting payment', draft: 'Drafts', paid: 'Paid', void: 'Void' }
const CURRENCIES = ['USD', 'EUR', 'RUB', 'GBP', 'KZT']

interface Invoice {
  id: string
  number: number
  customer: string
  customer_email: string
  link_kind: string
  link_id: string | null
  currency: string
  status: Status
  issued_on: string
  due_on: string
  note: string
  total_minor: number
  paid_minor: number
  balance_minor: number
  overdue: boolean
  days_overdue: number
  source: 'manual' | 'event'
  author: string | null
  created_at: string
  sent_at: string | null
  paid_at: string | null
  voided_at: string | null
}

interface Line {
  description: string
  quantity: number
  unit_price_minor: number
  amount_minor: number
}

interface Payment {
  id: string
  amount_minor: number
  paid_on: string
  note: string
  author: string | null
  created_at: string
}

interface Full {
  invoice: Invoice
  lines: Line[]
  payments: Payment[]
  issuer: string
}

interface CurrencySummary {
  currency: string
  outstanding_minor: number
  overdue_minor: number
  overdue_count: number
  paid_month_minor: number
  invoices: number
}

interface Summary {
  currencies: CurrencySummary[]
  drafts: number
  default_currency: string
}

interface LinkRef {
  link_kind: string
  link_id: string
}

function useWs() {
  return useShell().workspace.id
}

function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['invoices'] })
}

function linkFromUrl(): LinkRef | null {
  const q = new URLSearchParams(window.location.search)
  const kind = q.get('link_kind')
  const id = q.get('link_id')
  return kind && id ? { link_kind: kind, link_id: id } : null
}

/** Money in minor units, written for the language with the sign of the currency. */
function money(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(getLang() === 'ru' ? 'ru-RU' : 'en-US', { style: 'currency', currency }).format(minor / 100)
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`
  }
}

/** What a person types as money ("1 500,50", "1500.5") in minor units; NaN when it is not a number. */
function parseMoney(v: string): number {
  const n = Number(v.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) : Number.NaN
}

function invoiceNo(n: number): string {
  return `INV-${String(n).padStart(4, '0')}`
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

// --- small parts --------------------------------------------------------------------------------------------------------------------------------------------

function StatusBadge({ invoice }: { invoice: Invoice }) {
  if (invoice.overdue)
    return (
      <span className="ui-badge ui-badge-destructive" data-testid="invoice-overdue">
        {tr('{days} d overdue', { days: invoice.days_overdue })}
      </span>
    )
  const tone = { draft: 'outline', sent: 'secondary', paid: 'default', void: 'ghost' }[invoice.status]
  return (
    <span className={`ui-badge ui-badge-${tone} iv-status-${invoice.status}`} data-testid="invoice-status" data-status={invoice.status}>
      {invoice.status === 'sent' && invoice.paid_minor > 0 ? tr('Part paid') : tr(STATUS_LABEL[invoice.status])}
    </span>
  )
}

/** The record of another module an invoice is about: the registry of the web SDK shows its current name and opens it. */
function InvoiceRecord({ link }: { link: Pick<Invoice, 'link_kind' | 'link_id'> }) {
  if (!link.link_kind || !link.link_id) return null
  return <RecordLink kind={link.link_kind} id={link.link_id} className="iv-record" />
}

function InvoiceTable({ rows }: { rows: Invoice[] }) {
  if (rows.length === 0) return <Empty>{tr('No invoices here.')}</Empty>
  return (
    <div className="ac-scroll" data-testid="invoice-list">
      <Table
        rows={rows}
        rowKey={(i) => i.id}
        columns={[
          {
            header: tr('Number'),
            cell: (i) => (
              <Link to="/app/invoices/$id" params={{ id: i.id }} className="iv-link" data-testid="invoice-link">
                {invoiceNo(i.number)}
              </Link>
            ),
          },
          { header: tr('Customer'), cell: (i) => i.customer },
          { header: tr('Date'), cell: (i) => formatDate(i.issued_on) },
          { header: tr('Pay by'), cell: (i) => formatDate(i.due_on) },
          { header: tr('Total'), align: 'right', cell: (i) => <span className="iv-num">{money(i.total_minor, i.currency)}</span> },
          {
            header: tr('Owed'),
            align: 'right',
            cell: (i) => (i.status === 'sent' ? <span className="iv-num">{money(i.balance_minor, i.currency)}</span> : <span className="ac-muted">—</span>),
          },
          { header: tr('Status'), align: 'right', cell: (i) => <StatusBadge invoice={i} /> },
        ]}
      />
    </div>
  )
}

// --- the list -----------------------------------------------------------------------------------------------------------------------------------------------

function InvoicesPage() {
  const ws = useWs()
  const canWrite = useCan('invoices.write')
  const navigate = useNavigate()
  const [link, setLink] = useState<LinkRef | null>(linkFromUrl)
  const [status, setStatus] = useState<(typeof FILTERS)[number]>('')
  const [q, setQ] = useState('')
  const query = { status: status || undefined, q: q || undefined, link_kind: link?.link_kind, link_id: link?.link_id }
  const invoices = useQuery({ queryKey: ['invoices', 'list', ws, query], queryFn: () => api<Invoice[]>('/invoices', { query }) })
  const summary = useQuery({ queryKey: ['invoices', 'summary', ws], queryFn: () => api<Summary>('/invoices/summary') })
  const [main, ...others] = summary.data?.currencies ?? []
  const linked = useRecord(link ? { kind: link.link_kind, id: link.link_id } : null)
  const newSearch = link ? `?${new URLSearchParams({ ...link, customer: linked.data?.title ?? '' }).toString()}` : ''
  return (
    <Page
      title={link ? tr('Invoices: {name}', { name: linked.data?.title ?? '…' }) : tr('Invoices')}
      description={tr('What customers owe, what is overdue and what came in this month.')}
      actions={
        canWrite && (
          <Button onClick={() => navigate({ href: `/app/invoices/new${newSearch}` })} data-testid="invoice-new">
            {tr('New invoice')}
          </Button>
        )
      }
    >
      {!link && summary.data && (
        <>
          <StatGrid>
            <Stat label={tr('Owed to you')} value={main ? money(main.outstanding_minor, main.currency) : '—'} />
            <Stat
              label={tr('Overdue')}
              value={<span className={main?.overdue_minor ? 'iv-bad' : undefined}>{main ? money(main.overdue_minor, main.currency) : '—'}</span>}
              hint={main?.overdue_count ? tr('Invoices: {n}', { n: main.overdue_count }) : undefined}
            />
            <Stat label={tr('Paid this month')} value={main ? money(main.paid_month_minor, main.currency) : '—'} />
            <Stat label={tr('Drafts')} value={summary.data.drafts} />
          </StatGrid>
          {others.length > 0 && (
            <p className="ac-muted iv-others">
              {others.map((c) => tr('{currency}: owed {owed}, overdue {overdue}', { currency: c.currency, owed: money(c.outstanding_minor, c.currency), overdue: money(c.overdue_minor, c.currency) })).join(' · ')}
            </p>
          )}
        </>
      )}
      {link && (
        <div className="iv-linkbar" data-testid="invoice-linkbar">
          <span>{tr('Invoices of')}</span> <InvoiceRecord link={link} />
          <Button variant="ghost" onClick={() => (setLink(null), window.history.replaceState(null, '', window.location.pathname))}>
            {tr('Show every invoice')}
          </Button>
        </div>
      )}
      <div className="iv-filters" data-testid="invoice-filters">
        {FILTERS.map((f) => (
          <Button key={f || 'all'} variant={status === f ? 'primary' : 'outline'} onClick={() => setStatus(f)} data-testid={`filter-${f || 'all'}`}>
            {tr(FILTER_LABEL[f])}
          </Button>
        ))}
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Customer or number')} data-testid="filter-q" />
      </div>
      <ErrorText error={invoices.error ?? summary.error} />
      {invoices.isSuccess && <InvoiceTable rows={invoices.data} />}
    </Page>
  )
}

// --- the form of a draft ------------------------------------------------------------------------------------------------------------------------------------

interface LineDraft {
  description: string
  quantity: string
  price: string
}

function InvoiceForm({ full, defaultCurrency }: { full?: Full; defaultCurrency: string }) {
  const refresh = useRefresh()
  const navigate = useNavigate()
  const q = new URLSearchParams(window.location.search)
  const [link, setLink] = useState<LinkRef | null>(full ? null : linkFromUrl)
  const issued = full?.invoice.issued_on ?? today()
  const [f, setF] = useState({
    customer: full?.invoice.customer ?? q.get('customer') ?? '',
    customer_email: full?.invoice.customer_email ?? q.get('email') ?? '',
    currency: full?.invoice.currency ?? defaultCurrency,
    issued_on: issued,
    due_on: full?.invoice.due_on ?? addDays(issued, 14),
    note: full?.invoice.note ?? '',
  })
  const [lines, setLines] = useState<LineDraft[]>(
    full?.lines.map((l) => ({ description: l.description, quantity: String(l.quantity), price: String(l.unit_price_minor / 100) })) ?? [{ description: '', quantity: '1', price: '' }],
  )
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const setLine = (i: number, k: keyof LineDraft) => (e: { target: { value: string } }) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)))
  const amounts = lines.map((l) => Math.round(Number(l.quantity.replace(',', '.')) * parseMoney(l.price)))
  const total = amounts.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0)
  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...f,
        ...(link ?? {}),
        lines: lines.map((l) => ({ description: l.description, quantity: Number(l.quantity.replace(',', '.')), unit_price_minor: parseMoney(l.price) })),
      }
      return full ? api<Invoice>(`/invoices/${full.invoice.id}`, { method: 'PUT', body }) : api<Invoice>('/invoices', { body })
    },
    onSuccess: (inv) => (refresh(), navigate({ to: '/app/invoices/$id', params: { id: inv.id } })),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <form className="ac-form" onSubmit={submit} data-testid="invoice-form">
      <Card title={tr('Customer')}>
        <div className="ac-form ac-form-row">
          <Field label={tr('Customer')}>
            <Input value={f.customer} onChange={set('customer')} required maxLength={200} data-testid="form-customer" />
          </Field>
          <Field label={tr('E-mail')}>
            <Input type="email" value={f.customer_email} onChange={set('customer_email')} maxLength={200} data-testid="form-email" />
          </Field>
          <Field label={tr('Currency')}>
            <Select value={f.currency} onChange={set('currency')} data-testid="form-currency">
              {[...new Set([f.currency, ...CURRENCIES])].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={tr('Date')}>
            <Input type="date" value={f.issued_on} onChange={set('issued_on')} required data-testid="form-issued" />
          </Field>
          <Field label={tr('Pay by')}>
            <Input type="date" value={f.due_on} min={f.issued_on} onChange={set('due_on')} required data-testid="form-due" />
          </Field>
        </div>
        {full ? (
          full.invoice.link_kind && (
            <p className="ac-muted">
              {tr('Linked to')} <InvoiceRecord link={full.invoice} />
            </p>
          )
        ) : (
          <div className="ui-field">
            <span className="ui-label">{tr('Linked to')}</span>
            <RecordPicker
              value={link ? { kind: link.link_kind, id: link.link_id } : null}
              onChange={(v, found) => {
                setLink(v ? { link_kind: v.kind, link_id: v.id } : null)
                if (found?.title && !f.customer.trim()) setF({ ...f, customer: found.title })
              }}
              exclude={['invoices.invoice', 'tasks.task']}
              placeholder={tr('A client, a company, a project...')}
              testid="form-link"
            />
          </div>
        )}
      </Card>
      <Card title={tr('Lines')}>
        <div className="iv-lines" data-testid="form-lines">
          <div className="iv-line iv-line-head ac-muted">
            <span>{tr('Description')}</span>
            <span>{tr('Quantity')}</span>
            <span>{tr('Price')}</span>
            <span className="iv-num">{tr('Amount')}</span>
            <span />
          </div>
          {lines.map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines have no ids until they are saved
            <div key={i} className="iv-line" data-testid="form-line">
              <Input value={l.description} onChange={setLine(i, 'description')} required maxLength={300} aria-label={tr('Description')} data-testid="line-description" />
              <Input value={l.quantity} onChange={setLine(i, 'quantity')} inputMode="decimal" required aria-label={tr('Quantity')} data-testid="line-quantity" />
              <Input value={l.price} onChange={setLine(i, 'price')} inputMode="decimal" required aria-label={tr('Price')} data-testid="line-price" />
              <span className="iv-num">{Number.isFinite(amounts[i]) ? money(amounts[i], f.currency) : '—'}</span>
              <Button type="button" variant="ghost" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={tr('Remove the line')}>
                ×
              </Button>
            </div>
          ))}
          <div className="iv-line iv-line-total">
            <Button type="button" variant="outline" onClick={() => setLines([...lines, { description: '', quantity: '1', price: '' }])} data-testid="line-add">
              {tr('Add a line')}
            </Button>
            <span />
            <b>{tr('Total')}</b>
            <b className="iv-num" data-testid="form-total">
              {money(total, f.currency)}
            </b>
            <span />
          </div>
        </div>
      </Card>
      <Card title={tr('Note')}>
        <textarea className="ui-textarea-control iv-textarea" value={f.note} onChange={set('note')} maxLength={2000} rows={3} placeholder={tr('Bank details, terms, thanks')} data-testid="form-note" />
      </Card>
      <ErrorText error={save.error} />
      <div className="iv-actions">
        <Button type="submit" disabled={save.isPending} data-testid="form-save">
          {tr('Save the draft')}
        </Button>
        <Link to={full ? '/app/invoices/$id' : '/app/invoices'} params={full ? { id: full.invoice.id } : {}} className={buttonClass('ghost')}>
          {tr('Cancel')}
        </Link>
      </div>
    </form>
  )
}

function NewInvoicePage() {
  const ws = useWs()
  const summary = useQuery({ queryKey: ['invoices', 'summary', ws], queryFn: () => api<Summary>('/invoices/summary') })
  return (
    <Page title={tr('New invoice')} description={tr('A draft first: check it, then mark it as sent.')}>
      <ErrorText error={summary.error} />
      {summary.data && <InvoiceForm defaultCurrency={summary.data.default_currency} />}
    </Page>
  )
}

function EditInvoicePage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const full = useFull(id)
  return (
    <Page title={full.data ? tr('Edit {number}', { number: invoiceNo(full.data.invoice.number) }) : tr('Invoice')}>
      <ErrorText error={full.error} />
      {full.data &&
        (full.data.invoice.status === 'draft' ? <InvoiceForm full={full.data} defaultCurrency={full.data.invoice.currency} /> : <Empty>{tr('Only a draft can be changed')}</Empty>)}
    </Page>
  )
}

// --- one invoice --------------------------------------------------------------------------------------------------------------------------------------------

function useFull(id: string) {
  const ws = useWs()
  return useQuery({ queryKey: ['invoices', 'one', ws, id], queryFn: () => api<Full>(`/invoices/${id}`) })
}

function InvoicePage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const full = useFull(id)
  const i = full.data?.invoice
  return (
    <Page title={i ? invoiceNo(i.number) : tr('Invoice')} description={i ? <StatusBadge invoice={i} /> : undefined} actions={<Link to="/app/invoices">{tr('Invoices')}</Link>}>
      <ErrorText error={full.error} />
      {full.data && <InvoiceView full={full.data} />}
    </Page>
  )
}

function InvoiceView({ full }: { full: Full }) {
  const { invoice: i, lines, payments, issuer } = full
  const refresh = useRefresh()
  const navigate = useNavigate()
  const canWrite = useCan('invoices.write')
  const canVoid = useCan('invoices.void')
  const act = useMutation({
    mutationFn: ({ path, method = 'POST' }: { path: string; method?: 'POST' | 'DELETE' }) => api(`/invoices/${i.id}${path}`, { method }),
    onSuccess: (_, v) => (refresh(), v.path === '' && navigate({ to: '/app/invoices' })),
  })
  return (
    <div className="iv-view">
      <div className="iv-actions" data-testid="invoice-actions">
        {canWrite && i.status === 'draft' && (
          <>
            <Button onClick={() => act.mutate({ path: '/send' })} data-testid="invoice-send">
              {tr('Mark as sent')}
            </Button>
            <Link to="/app/invoices/$id/edit" params={{ id: i.id }} className={buttonClass('outline')} data-testid="invoice-edit">
              {tr('Edit')}
            </Link>
            <Button variant="danger" onClick={() => window.confirm(tr('Delete this draft?')) && act.mutate({ path: '', method: 'DELETE' })} data-testid="invoice-delete">
              {tr('Delete')}
            </Button>
          </>
        )}
        <Button variant="outline" onClick={() => window.print()} data-testid="invoice-print">
          {tr('Print or save as PDF')}
        </Button>
        {canVoid && i.status === 'sent' && i.paid_minor === 0 && (
          <Button variant="ghost" onClick={() => window.confirm(tr('Void this invoice? Nobody will owe it any more.')) && act.mutate({ path: '/void' })} data-testid="invoice-void">
            {tr('Void')}
          </Button>
        )}
      </div>
      <ErrorText error={act.error} />
      <div className="ac-grid iv-grid">
        <article className="ui-card iv-paper" data-testid="invoice-paper">
          <header className="iv-paper-head">
            <div>
              <h2>{tr('Invoice {number}', { number: invoiceNo(i.number) })}</h2>
              <p className="ac-muted">
                {tr('Date')}: {formatDate(i.issued_on)} · {tr('Pay by')}: {formatDate(i.due_on)}
              </p>
            </div>
            <div className="iv-paper-parties">
              <div>
                <span className="ac-muted">{tr('From')}</span>
                <b>{issuer}</b>
              </div>
              <div>
                <span className="ac-muted">{tr('To')}</span>
                <b>{i.customer}</b>
                {i.customer_email && <span>{i.customer_email}</span>}
              </div>
            </div>
          </header>
          <table className="iv-table">
            <thead>
              <tr>
                <th>{tr('Description')}</th>
                <th className="iv-num">{tr('Quantity')}</th>
                <th className="iv-num">{tr('Price')}</th>
                <th className="iv-num">{tr('Amount')}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, n) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the lines are ordered by position
                <tr key={n}>
                  <td>{l.description}</td>
                  <td className="iv-num">{l.quantity}</td>
                  <td className="iv-num">{money(l.unit_price_minor, i.currency)}</td>
                  <td className="iv-num">{money(l.amount_minor, i.currency)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>{tr('Total')}</td>
                <td className="iv-num" data-testid="invoice-total">
                  {money(i.total_minor, i.currency)}
                </td>
              </tr>
              {i.paid_minor > 0 && (
                <tr>
                  <td colSpan={3}>{tr('Paid')}</td>
                  <td className="iv-num">{money(i.paid_minor, i.currency)}</td>
                </tr>
              )}
              {i.status === 'sent' && (
                <tr className="iv-owed">
                  <td colSpan={3}>{tr('Owed')}</td>
                  <td className="iv-num" data-testid="invoice-owed">
                    {money(i.balance_minor, i.currency)}
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
          {i.note && <p className="iv-note">{i.note}</p>}
        </article>
        <div className="ac-form">
          {canWrite && i.status === 'sent' && <PaymentForm key={i.balance_minor} invoice={i} />}
          <Card title={tr('Payments')}>
            {payments.length === 0 ? (
              <p className="ac-muted">{tr('No payments yet.')}</p>
            ) : (
              <ul className="ac-list" data-testid="invoice-payments">
                {payments.map((p) => (
                  <li key={p.id} className="iv-payment">
                    <span>{formatDate(p.paid_on)}</span>
                    <b className="iv-num">{money(p.amount_minor, i.currency)}</b>
                    {p.note && <span className="ac-muted">{p.note}</span>}
                    {canWrite && (
                      <Button variant="ghost" onClick={() => window.confirm(tr('Take this payment back?')) && act.mutate({ path: `/payments/${p.id}`, method: 'DELETE' })}>
                        {tr('Take back')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={tr('Details')}>
            <dl className="iv-details">
              {i.link_kind && (
                <>
                  <dt>{tr('About')}</dt>
                  <dd>
                    <InvoiceRecord link={i} />
                  </dd>
                </>
              )}
              <dt>{tr('Made by')}</dt>
              <dd>{i.source === 'event' ? tr('{name}, automatically', { name: i.author ?? '—' }) : (i.author ?? '—')}</dd>
              {i.sent_at && (
                <>
                  <dt>{tr('Sent')}</dt>
                  <dd>{formatDate(i.sent_at)}</dd>
                </>
              )}
              {i.paid_at && (
                <>
                  <dt>{tr('Paid')}</dt>
                  <dd>{formatDate(i.paid_at)}</dd>
                </>
              )}
              {i.voided_at && (
                <>
                  <dt>{tr('Void')}</dt>
                  <dd>{formatDate(i.voided_at)}</dd>
                </>
              )}
            </dl>
          </Card>
        </div>
      </div>
    </div>
  )
}

function PaymentForm({ invoice }: { invoice: Invoice }) {
  const refresh = useRefresh()
  const [f, setF] = useState({ amount: String(invoice.balance_minor / 100), paid_on: today(), note: '' })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const pay = useMutation({
    mutationFn: () => api(`/invoices/${invoice.id}/payments`, { body: { amount_minor: parseMoney(f.amount), paid_on: f.paid_on, note: f.note } }),
    onSuccess: refresh,
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    pay.mutate()
  }
  return (
    <Card title={tr('Record a payment')}>
      <form className="ac-form" onSubmit={submit} data-testid="payment-form">
        <div className="ac-form ac-form-row">
          <Field label={tr('Amount')}>
            <Input value={f.amount} onChange={set('amount')} inputMode="decimal" required data-testid="payment-amount" />
          </Field>
          <Field label={tr('Date')}>
            <Input type="date" value={f.paid_on} max={today()} onChange={set('paid_on')} required data-testid="payment-date" />
          </Field>
        </div>
        <Field label={tr('Note')}>
          <Input value={f.note} onChange={set('note')} maxLength={300} placeholder={tr('Bank transfer, cash')} />
        </Field>
        <ErrorText error={pay.error} />
        <Button type="submit" disabled={pay.isPending} data-testid="payment-save">
          {tr('Record the payment')}
        </Button>
      </form>
    </Card>
  )
}

// --- the dashboard widget ----------------------------------------------------------------------------------------------------------------------------------

function OverdueWidget() {
  const ws = useWs()
  const query = { status: 'overdue' }
  const invoices = useQuery({ queryKey: ['invoices', 'list', ws, query], queryFn: () => api<Invoice[]>('/invoices', { query }) })
  const rows = (invoices.data ?? []).slice(0, 5)
  return (
    <Card title={tr('Overdue invoices')} actions={<Link to="/app/invoices">{tr('Invoices')}</Link>}>
      <ErrorText error={invoices.error} />
      {invoices.isSuccess && rows.length === 0 ? (
        <p className="ac-muted">{tr('Everybody paid on time.')}</p>
      ) : (
        <ul className="ac-list" data-testid="overdue-widget">
          {rows.map((i) => (
            <li key={i.id} className="iv-widget-row">
              <Link to="/app/invoices/$id" params={{ id: i.id }} className="iv-link">
                {invoiceNo(i.number)}
              </Link>
              <span>{i.customer}</span>
              <b className="iv-num">{money(i.balance_minor, i.currency)}</b>
              <StatusBadge invoice={i} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// --- the places of a customer's page in other modules ------------------------------------------------------------------------------------------------------

/** The kinds of record an invoice is usually made out to (a kind whose module is not in the build never shows up). */
const CUSTOMER_KINDS = ['contacts.company', 'contacts.person', 'agency.project']

function useRecordInvoices(kind: string, id: string) {
  const ws = useWs()
  const query = { link_kind: kind, link_id: id }
  return useQuery({ queryKey: ['invoices', 'list', ws, query], queryFn: () => api<Invoice[]>('/invoices', { query }) })
}

/** The Invoices tab of a customer's page. */
function RecordInvoices({ kind, id }: RecordProps) {
  const list = useRecordInvoices(kind, id)
  return (
    <div data-testid="record-invoices">
      <ErrorText error={list.error} />
      {list.data && <InvoiceTable rows={list.data} />}
    </div>
  )
}

/** What the customer owes, per currency: the balance of the sent invoices and how much of it is overdue. */
function BalanceCard({ kind, id }: RecordProps) {
  const list = useRecordInvoices(kind, id)
  const rows = list.data ?? []
  const by = new Map<string, { owed: number; overdue: number; paid: number }>()
  for (const i of rows) {
    if (i.status === 'draft' || i.status === 'void') continue
    const b = by.get(i.currency) ?? { owed: 0, overdue: 0, paid: 0 }
    b.paid += i.paid_minor
    if (i.status === 'sent') {
      b.owed += i.balance_minor
      if (i.overdue) b.overdue += i.balance_minor
    }
    by.set(i.currency, b)
  }
  return (
    <Card title={tr('Invoices')} actions={<Link to="/app/invoices" search={{ link_kind: kind, link_id: id }}>{tr('All')}</Link>}>
      <ErrorText error={list.error} />
      {list.isSuccess && by.size === 0 ? (
        <p className="ac-muted">{tr('No invoices yet.')}</p>
      ) : (
        <dl className="iv-balance" data-testid="record-balance">
          {[...by].map(([currency, b]) => (
            <div key={currency}>
              <dt>{tr('Owes')}</dt>
              <dd className={b.overdue ? 'iv-bad' : undefined}>{money(b.owed, currency)}</dd>
              {b.overdue > 0 && (
                <>
                  <dt>{tr('Overdue')}</dt>
                  <dd className="iv-bad">{money(b.overdue, currency)}</dd>
                </>
              )}
              <dt>{tr('Paid')}</dt>
              <dd>{money(b.paid, currency)}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  )
}

/** "New invoice" in the header of a customer's page: the form opens linked to the record, the customer filled with its name. */
function NewInvoiceButton({ kind, id }: RecordProps) {
  const navigate = useNavigate()
  const rec = useRecord({ kind, id })
  const search = new URLSearchParams({ link_kind: kind, link_id: id, customer: rec.data?.title ?? '' })
  return (
    <Button variant="outline" onClick={() => navigate({ href: `/app/invoices/new?${search.toString()}` })} data-testid="record-new-invoice">
      {tr('New invoice')}
    </Button>
  )
}

export default defineModule({
  id: 'invoices',
  label: 'Invoices',
  nav: [
    { to: '/app/invoices', label: 'Invoices', icon: 'finance', permission: 'invoices.read' },
    { to: '/app/invoices/new', label: 'New invoice', icon: 'documents', permission: 'invoices.write' },
  ],
  routes: [
    { path: 'invoices', component: InvoicesPage },
    { path: 'invoices/new', component: NewInvoicePage },
    { path: 'invoices/$id', component: InvoicePage },
    { path: 'invoices/$id/edit', component: EditInvoicePage },
  ],
  widgets: [{ id: 'overdue', component: OverdueWidget, permission: 'invoices.read' }],
  // on the page of a customer (a company, a person, an agency client or project): its invoices, what it owes, a new invoice to it
  extends: [
    { place: 'record.tabs', id: 'invoices', kinds: CUSTOMER_KINDS, label: 'Invoices', component: RecordInvoices, permission: 'invoices.read' },
    { place: 'record.sidebar', id: 'balance', kinds: CUSTOMER_KINDS, component: BalanceCard, permission: 'invoices.read' },
    { place: 'record.actions', id: 'new', kinds: CUSTOMER_KINDS, component: NewInvoiceButton, permission: 'invoices.write' },
  ],
  translations: { ru },
})
