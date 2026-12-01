// Quotes: the list, the details with the status buttons and the attached documents, new and edit. Routes: /app/quotes, /new, /$id, /$id/edit.
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { CircleCheck, FileText, Mail, Receipt } from 'lucide-react'
import type { CrmDocument, Quote } from '../../../shared/schemas'
import { QUOTE_STATUSES } from '../../../shared/schemas'
import { Badge, Button, Card, DataTable, DeleteButton, DetailList, EmptyState, FormError, LinkButton, Loading, LoadError, PageHeader, Person, StatCard, StatGrid, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { QuoteForm, type QuoteDraft } from './QuoteForm'
import { formatMoney, lineTotal } from './money'

export const quoteTone = (status: string) => (status === 'Sent' ? 'info' : status === 'Accepted' ? 'success' : status === 'Declined' ? 'destructive' : status === 'Expired' ? 'warning' : 'secondary')
const useId = () => (useParams({ strict: false }) as { id: string }).id

export function QuotesList() {
  const q = useCrm<Quote[]>('/documents/quotes')
  const columns: Column<Quote>[] = [
    { key: 'number', label: tr('Number'), render: (r) => <code>{r.quote_number}</code>, sort: (r) => r.quote_number },
    { key: 'customer', label: tr('Customer'), render: (r) => <Person name={r.customer_name} sub={r.customer_email} />, sort: (r) => r.customer_name.toLowerCase() },
    { key: 'status', label: tr('Status'), render: (r) => <Badge tone={quoteTone(r.status)}>{tr(r.status)}</Badge>, sort: (r) => r.status, facet: (r) => tr(r.status) },
    { key: 'total', label: tr('Total'), render: (r) => <span className="ui-cell-number">{formatMoney(r.total_minor, r.currency)}</span>, sort: (r) => r.total_minor },
  ]
  const rows = q.data ?? []
  const count = (s: string) => rows.filter((r) => r.status === s).length
  return (
    <>
      <PageHeader title={tr('Quotes')} description={tr('Commercial offers for your customers.')}>
        <LinkButton to="/app/documents">{tr('Documents')}</LinkButton>
        <LinkButton variant="default" to="/app/quotes/new" data-testid="new-quote">{tr('New quote')}</LinkButton>
      </PageHeader>
      {q.isPending && <Loading what="quotes" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && rows.length === 0 && <EmptyState title={tr('No quotes yet')} description={tr('Create the first quote to get started.')} />}
      {q.data && rows.length > 0 && (
        <>
          <StatGrid>
            <StatCard label={tr('Quotes')} value={rows.length} icon={<Receipt size={18} />} testid="stat-quotes" />
            <StatCard label={tr('Drafts')} value={count('Draft')} icon={<FileText size={18} />} />
            <StatCard label={tr('Awaiting reply')} value={count('Sent')} icon={<Mail size={18} />} tone="info" />
            <StatCard label={tr('Accepted')} value={count('Accepted')} icon={<CircleCheck size={18} />} tone="success" />
          </StatGrid>
          <DataTable id="quotes" label={tr('Quotes')} columns={columns} rows={rows} rowId={(r) => r.id} href={(r) => ({ to: '/app/quotes/$id', params: { id: r.id } })} searchText={(r) => `${r.quote_number} ${r.customer_name} ${r.customer_email} ${r.status}`} placeholder={tr('Filter quotes…')} entity="quotes" />
        </>
      )}
    </>
  )
}

export function QuoteDetail() {
  const id = useId()
  const navigate = useNavigate()
  const quote = useCrm<Quote>(`/documents/quotes/${id}`)
  const docs = useCrm<CrmDocument[]>('/documents')
  const remove = useAct(() => crm('DELETE', `/documents/quotes/${id}`), { ok: 'Quote deleted', quiet: true, done: () => void navigate({ to: '/app/quotes' }) })
  const setStatus = useAct((status: string) => crm<Quote>('PATCH', `/documents/quotes/${id}`, { status }), { ok: 'Status updated', quiet: true })
  if (quote.isPending) return <Loading what="quote" />
  if (quote.error) return <LoadError error={quote.error} />
  const qt = quote.data
  const attached = (docs.data ?? []).filter((d) => d.quote_id === qt.id)
  return (
    <>
      <PageHeader title={`${qt.quote_number} · ${qt.customer_name}`} description={tr('Quote details')}>
        <Badge tone={quoteTone(qt.status)} data-testid="quote-status-badge">{tr(qt.status)}</Badge>
        <LinkButton to="/app/quotes">{tr('Back')}</LinkButton>
        <LinkButton to="/app/quotes/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this quote?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card>
        <DetailList rows={[[tr('Customer'), qt.customer_name], [tr('Email'), qt.customer_email], [tr('Currency'), qt.currency], [tr('Valid until'), qt.valid_until ?? '—'], [tr('Notes'), qt.notes ?? '—'], [tr('Total'), <span data-testid="quote-total">{formatMoney(qt.total_minor, qt.currency)}</span>]]} />
      </Card>
      <h2 className="ui-page-title">{tr('Line items')}</h2>
      <div className="ui-data-table">
        <table className="ui-table" data-testid="quote-lines">
          <thead><tr><th>{tr('Description')}</th><th>{tr('Qty')}</th><th>{tr('Unit price')}</th><th>{tr('Amount')}</th></tr></thead>
          <tbody>
            {qt.line_items.map((it, i) => (
              <tr key={i} data-testid="line-row">
                <td>{it.description}</td>
                <td>{it.quantity}</td>
                <td>{formatMoney(it.unit_price_minor, qt.currency)}</td>
                <td>{formatMoney(lineTotal(it), qt.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ui-page-actions" role="group" aria-label={tr('Change status')}>
        {QUOTE_STATUSES.filter((s) => s !== qt.status).map((s) => (
          <Button key={s} variant="outline" data-testid={`mark-${s.toLowerCase()}`} disabled={setStatus.pending} onClick={() => setStatus.run(s)}>{tr('Mark {status}', { status: tr(s).toLowerCase() })}</Button>
        ))}
      </div>
      <PageHeader title={tr('Documents')} description={tr('Documents attached to this quote.')}>
        <LinkButton variant="default" to="/app/documents/new" search={{ quote: qt.id }} data-testid="new-document">{tr('New document')}</LinkButton>
      </PageHeader>
      {docs.isPending && <Loading what="documents" />}
      {docs.data && attached.length === 0 && <EmptyState title={tr('No documents attached')} />}
      {attached.length > 0 && (
        <ul data-testid="quote-documents">
          {attached.map((d) => (
            <li key={d.id}>
              <Link to="/app/documents/$id" params={{ id: d.id }} className="ui-resource-link">{d.title}</Link>
              {` — ${tr(d.status)}`}
            </li>
          ))}
        </ul>
      )}
      <FormError error={remove.error ?? setStatus.error} />
    </>
  )
}

export function QuoteNew() {
  const navigate = useNavigate()
  const create = useAct((d: QuoteDraft) => crm<Quote>('POST', '/documents/quotes', { customer_name: d.customer_name, customer_email: d.customer_email, currency: d.currency, line_items: d.line_items, valid_until: d.valid_until, notes: d.notes }), {
    ok: 'Quote created',
    quiet: true,
    done: (q) => void navigate({ to: '/app/quotes/$id', params: { id: q.id } }),
  })
  return (
    <>
      <PageHeader title={tr('New quote')} description={tr('Prices are entered per unit, for example 12.50.')} />
      <QuoteForm submitLabel={tr('Create quote')} pending={create.pending} error={create.error} cancel={{ to: '/app/quotes' }} onSave={(d) => create.run(d)} />
    </>
  )
}

export function QuoteEdit() {
  const id = useId()
  const navigate = useNavigate()
  const quote = useCrm<Quote>(`/documents/quotes/${id}`)
  const save = useAct((d: QuoteDraft) => crm<Quote>('PUT', `/documents/quotes/${id}`, d), { ok: 'Quote updated', quiet: true, done: (q) => void navigate({ to: '/app/quotes/$id', params: { id: q.id } }) })
  return (
    <>
      <PageHeader title={tr('Edit quote')} description={tr('Update the customer, lines and status.')} />
      {quote.isPending && <Loading what="quote" />}
      {quote.error && <LoadError error={quote.error} />}
      {quote.data && <QuoteForm initial={quote.data} submitLabel={tr('Save changes')} pending={save.pending} error={save.error} cancel={{ to: '/app/quotes/$id', params: { id } }} onSave={(d) => save.run(d)} />}
    </>
  )
}
