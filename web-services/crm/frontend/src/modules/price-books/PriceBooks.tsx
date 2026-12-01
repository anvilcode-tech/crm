// The price book screens (legacy: pages/price_books): the list, a book with its quote calculator, the create and edit pages.
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { Boxes, Package, Tag } from 'lucide-react'
import type { PriceBook, PriceQuote } from '../../../shared/schemas'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { Badge, Button, Card, DataTable, DeleteButton, DetailList, EmptyState, Field, Form, FormActions, FormError, Input, LinkButton, LoadError, Loading, PageHeader, StatCard, StatGrid, type Column } from '../../components/ui/kit'
import { formatMinor } from './money'
import { parseQuantities } from './parse'
import { PriceBookForm, type PriceBookValues } from './PriceBookForm'

export function PriceBookList() {
  const q = useCrm<PriceBook[]>('/price-books')
  const rows = q.data ?? []
  const columns: Column<PriceBook>[] = [
    { key: 'name', label: tr('Name'), render: (b) => b.name, sort: (b) => b.name.toLowerCase() },
    { key: 'currency', label: tr('Currency'), render: (b) => <span className="ui-badge ui-badge-outline">{b.currency}</span>, sort: (b) => b.currency, facet: (b) => b.currency },
    { key: 'products', label: tr('Products'), render: (b) => <span className="ui-cell-number">{b.entries.length}</span>, sort: (b) => b.entries.length },
    { key: 'bundles', label: tr('Bundles'), render: (b) => <span className="ui-cell-number">{b.bundles.length}</span>, sort: (b) => b.bundles.length },
  ]
  return (
    <>
      <PageHeader title={tr('Price books')} description={tr('Tiered prices and bundle discounts.')}>
        <LinkButton to="/app/price-books/new" variant="default" data-testid="new-price-book">{tr('New price book')}</LinkButton>
      </PageHeader>
      {q.isPending && <Loading what="price books" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && rows.length === 0 && <EmptyState title={tr('No price books yet')} description={tr('Create the first price book to get started.')} />}
      {q.data && rows.length > 0 && (
        <div className="stack">
          <StatGrid>
            <StatCard label={tr('Price books')} value={rows.length} icon={<Tag size={18} />} testid="stat-books" />
            <StatCard label={tr('Priced products')} value={rows.reduce((s, b) => s + b.entries.length, 0)} icon={<Package size={18} />} tone="info" />
            <StatCard label={tr('Bundle discounts')} value={rows.reduce((s, b) => s + b.bundles.length, 0)} icon={<Boxes size={18} />} tone="success" />
          </StatGrid>
          <DataTable id="price-books" label={tr('Price books')} columns={columns} rows={rows} rowId={(b) => b.id} href={(b) => ({ to: '/app/price-books/$id', params: { id: b.id } })} searchText={(b) => `${b.name} ${b.currency}`} placeholder={tr('Filter price books…')} entity="price books" />
        </div>
      )}
    </>
  )
}

function QuoteCalculator({ book }: { book: PriceBook }) {
  const [text, setText] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const [result, setResult] = useState<PriceQuote | null>(null)
  const quote = useAct((quantities: Record<string, number>) => crm<PriceQuote>('POST', `/price-books/${book.id}/quote`, { quantities }), { quiet: true, done: (r) => setResult(r) })
  const submit = () => {
    setLocalError(null)
    setResult(null)
    quote.reset()
    let quantities: Record<string, number>
    try {
      quantities = parseQuantities(text)
    } catch (e) {
      return setLocalError((e as Error).message)
    }
    if (Object.keys(quantities).length === 0) return setLocalError(tr('Enter at least one product quantity.'))
    quote.run(quantities)
  }
  const money = (n: number) => formatMinor(n, result?.currency ?? book.currency)
  return (
    <div className="stack" data-testid="quote-calculator">
      <h2 className="ui-page-title">{tr('Try a quote')}</h2>
      <Form onSubmit={submit}>
        <Field label={tr('Product quantities')} id="quote-quantities" description={tr('Product ids of this book: {ids}', { ids: book.entries.map((e) => e.product_id).join(', ') })}>
          <Input id="quote-quantities" data-testid="quote-quantities" placeholder={tr('product_id:quantity, e.g. mug:5')} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <FormActions>
          <Button type="submit" data-testid="quote-submit" loading={quote.pending}>{tr('Quote')}</Button>
        </FormActions>
      </Form>
      <FormError error={localError} />
      <FormError error={quote.error} />
      {result && (
        <Card data-testid="quote-result">
          <div role="status">
            {result.lines.length > 0 && (
              <div className="ui-table-container">
                <table className="ui-table" aria-label={tr('Quote lines')}>
                  <thead><tr><th className="ui-table-head">{tr('Product')}</th><th className="ui-table-head">{tr('Quantity')}</th><th className="ui-table-head">{tr('Unit price')}</th><th className="ui-table-head">{tr('Line total')}</th></tr></thead>
                  <tbody>
                    {result.lines.map((l) => (
                      <tr key={l.product_id} className="ui-table-row" data-testid="quote-line">
                        <td className="ui-table-cell">{l.name}</td>
                        <td className="ui-table-cell">{l.quantity}</td>
                        <td className="ui-table-cell">{money(l.unit_price_minor)}</td>
                        <td className="ui-table-cell">{money(l.line_total_minor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <DetailList
              rows={[
                [tr('Subtotal'), <span data-testid="quote-subtotal">{money(result.subtotal_minor)}</span>],
                [tr('Savings'), <span data-testid="quote-savings">{money(result.total_discount_minor)}</span>],
                [tr('Total'), <strong data-testid="quote-total">{money(result.total_minor)}</strong>],
              ]}
            />
            {result.bundle_discounts.map((a) => (
              <p key={a.bundle_id} className="muted" style={{ padding: '0 24px 12px' }} data-testid="quote-bundle">{`${a.bundle_name} × ${a.occurrences} · −${money(a.discount_minor)}`}</p>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

export function PriceBookDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<PriceBook>(`/price-books/${id}`)
  const remove = useAct(() => crm('DELETE', `/price-books/${id}`), { ok: 'Price book deleted', done: () => void navigate({ to: '/app/price-books' }), quiet: true })
  if (q.isPending) return <Loading what="price book" />
  if (q.error) return <LoadError error={q.error} />
  const b = q.data!
  return (
    <>
      <PageHeader title={b.name} description={tr('Price book details')}>
        <Badge data-testid="currency-badge">{b.currency}</Badge>
        <LinkButton to="/app/price-books">{tr('Back')}</LinkButton>
        <LinkButton to="/app/price-books/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this price book?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <div className="stack">
        <Card>
          <DetailList rows={[[tr('Currency'), b.currency], [tr('Products'), b.entries.length], [tr('Bundles'), b.bundles.length]]} />
        </Card>
        <h2 className="ui-page-title">{tr('Products and tiers')}</h2>
        <div className="ui-table-container">
          <table className="ui-table" aria-label={tr('Products and tiers')} data-testid="entries">
            <thead><tr><th className="ui-table-head">{tr('Product')}</th><th className="ui-table-head">{tr('SKU')}</th><th className="ui-table-head">{tr('Tiers (from quantity: unit price)')}</th></tr></thead>
            <tbody>
              {b.entries.map((e) => (
                <tr key={e.product_id} className="ui-table-row" data-testid="entry">
                  <td className="ui-table-cell">{`${e.name} (${e.product_id})`}</td>
                  <td className="ui-table-cell">{e.sku}</td>
                  <td className="ui-table-cell">{e.tiers.map((t) => `${t.min_quantity}+: ${formatMinor(t.unit_price_minor, b.currency)}`).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {b.bundles.length > 0 && (
          <>
            <h2 className="ui-page-title">{tr('Bundle discounts')}</h2>
            <ul data-testid="bundles">
              {b.bundles.map((x) => (
                <li key={x.id} data-testid="bundle">
                  <strong>{x.name}</strong>
                  {tr(' — {discount}% off · {products}', { discount: `${Math.floor(x.discount_basis_points / 100)}.${String(x.discount_basis_points % 100).padStart(2, '0')}`, products: x.product_ids.join(' + ') })}
                </li>
              ))}
            </ul>
          </>
        )}
        <QuoteCalculator book={b} />
        {remove.error && <p role="alert" className="ui-field-error">{remove.error}</p>}
      </div>
    </>
  )
}

export function PriceBookNew() {
  const navigate = useNavigate()
  const create = useAct((v: PriceBookValues) => crm<PriceBook>('POST', '/price-books', v), { ok: 'Price book created', done: (b) => void navigate({ to: '/app/price-books/$id', params: { id: b.id } }), quiet: true })
  return (
    <>
      <PageHeader title={tr('New price book')} description={tr('Prices use fixed two-decimal precision.')} />
      <PriceBookForm submitLabel={tr('Create price book')} onSave={(v) => create.run(v)} pending={create.pending} error={create.error} cancel={{ to: '/app/price-books' }} />
    </>
  )
}

export function PriceBookEdit({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<PriceBook>(`/price-books/${id}`)
  const save = useAct((v: PriceBookValues) => crm<PriceBook>('PUT', `/price-books/${id}`, v), { ok: 'Price book updated', done: (b) => void navigate({ to: '/app/price-books/$id', params: { id: b.id } }), quiet: true })
  return (
    <>
      <PageHeader title={tr('Edit price book')} description={tr('Update tiers and bundles.')} />
      {q.isPending && <Loading what="price book" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && <PriceBookForm initial={q.data} submitLabel={tr('Save changes')} onSave={(v) => save.run(v)} pending={save.pending} error={save.error} cancel={{ to: '/app/price-books/$id', params: { id } }} />}
    </>
  )
}
