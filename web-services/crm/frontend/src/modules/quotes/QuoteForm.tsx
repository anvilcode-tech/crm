// The quote form (new and edit): the customer, the currency, the line items with a live total, the notes; the status only when editing.
import { Link, type LinkProps } from '@tanstack/react-router'
import { useState } from 'react'
import { QUOTE_STATUSES, type Quote, type QuoteLineItem } from '../../../shared/schemas'
import { Button, Field, FieldGroup, Form, FormActions, FormError, Input, Select, Textarea } from '../../components/ui/kit'
import { tr } from '../../core/i18n'
import { formatDecimal, formatMoney, parseMinor } from './money'

export interface QuoteDraft {
  customer_name: string
  customer_email: string
  currency: string
  line_items: QuoteLineItem[]
  valid_until: string | null
  notes: string | null
  status: string
}

interface Row {
  key: number
  description: string
  quantity: string
  price: string
}

/** One row as a line item, or null when it is not valid (a description, a whole quantity of 1 or more, a price like 12.50). */
function toItem(r: Row): QuoteLineItem | null {
  const description = r.description.trim()
  const quantity = /^\d+$/.test(r.quantity.trim()) ? Number(r.quantity.trim()) : 0
  const price = parseMinor(r.price)
  if (!description || quantity < 1 || price === null) return null
  return { description, quantity, unit_price_minor: price }
}
const rowTotal = (r: Row) => (parseMinor(r.price) ?? 0) * (/^\d+$/.test(r.quantity.trim()) ? Number(r.quantity.trim()) : 0)
const blank = (key: number): Row => ({ key, description: '', quantity: '1', price: '' })
const nonEmpty = (v: string) => (v.trim() ? v.trim() : null)

export function QuoteForm({ initial, submitLabel, pending, error, cancel, onSave }: { initial?: Quote; submitLabel: string; pending: boolean; error: string | null; cancel: LinkProps; onSave: (d: QuoteDraft) => void }) {
  const [customer, setCustomer] = useState(initial?.customer_name ?? '')
  const [email, setEmail] = useState(initial?.customer_email ?? '')
  const [currency, setCurrency] = useState(initial ? initial.currency : 'USD')
  const [validUntil, setValidUntil] = useState(initial?.valid_until ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [status, setStatus] = useState<string>(initial?.status ?? 'Draft')
  const [submitted, setSubmitted] = useState(false)
  const [rows, setRows] = useState<Row[]>(() =>
    initial?.line_items.length ? initial.line_items.map((it, i) => ({ key: i, description: it.description, quantity: String(it.quantity), price: formatDecimal(it.unit_price_minor) })) : [blank(0)],
  )
  const [nextKey, setNextKey] = useState(rows.length)

  const cur = currency.trim().toUpperCase()
  const customerError = submitted && !customer.trim() ? tr('Customer name is required.') : null
  const emailError = submitted && !email.includes('@') ? tr('Enter a valid email address.') : null
  const currencyError = submitted && !/^[A-Za-z]{3}$/.test(currency.trim()) ? tr('Use a three-letter currency code.') : null
  const linesError = submitted && rows.some((r) => !toItem(r)) ? tr('Each line needs a description, a whole quantity of 1 or more and a price like 12.50.') : null
  const total = rows.reduce((s, r) => s + rowTotal(r), 0)
  const patch = (key: number, p: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...p } : r)))

  const submit = () => {
    setSubmitted(true)
    const items = rows.map(toItem)
    if (items.some((i) => !i) || !customer.trim() || !email.includes('@') || !/^[A-Za-z]{3}$/.test(currency.trim())) return
    onSave({ customer_name: customer, customer_email: email, currency, line_items: items as QuoteLineItem[], valid_until: nonEmpty(validUntil), notes: nonEmpty(notes), status })
  }

  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Customer name')} id="quote-customer" error={customerError}>
          <Input id="quote-customer" data-testid="quote-customer" placeholder={tr('Ada Lovelace')} value={customer} onChange={(e) => setCustomer(e.target.value)} />
        </Field>
        <Field label={tr('Customer email')} id="quote-email" error={emailError}>
          <Input id="quote-email" data-testid="quote-email" type="email" placeholder={tr('ada@example.com')} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={tr('Currency')} id="quote-currency" error={currencyError}>
          <Input id="quote-currency" data-testid="quote-currency" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value)} />
        </Field>
        <Field label={tr('Valid until')} id="quote-valid" description={tr('Free text, for example "30 days" or a date.')}>
          <Input id="quote-valid" data-testid="quote-valid" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </Field>
        {initial && (
          <Field label={tr('Status')} id="quote-status">
            <Select id="quote-status" data-testid="quote-status" value={status} onChange={(e) => setStatus(e.target.value)} options={QUOTE_STATUSES.map((s) => ({ value: s, label: tr(s) }))} />
          </Field>
        )}
      </FieldGroup>

      <fieldset className="ui-fieldset">
        <legend className="ui-field-legend">{tr('Line items')}</legend>
        <div className="quote-lines" data-testid="quote-lines">
          {rows.map((r, i) => (
            <div className="quote-line" key={r.key} data-testid="quote-line">
              <Input aria-label={tr('Description')} placeholder={tr('Description')} data-testid={`line-description-${i}`} value={r.description} onChange={(e) => patch(r.key, { description: e.target.value })} />
              <Input aria-label={tr('Quantity')} type="number" min={1} step={1} data-testid={`line-quantity-${i}`} value={r.quantity} onChange={(e) => patch(r.key, { quantity: e.target.value })} />
              <Input aria-label={tr('Unit price')} placeholder={tr('0.00')} data-testid={`line-price-${i}`} value={r.price} onChange={(e) => patch(r.key, { price: e.target.value })} />
              <span className="quote-line-total" data-testid={`line-total-${i}`}>{formatMoney(rowTotal(r), cur)}</span>
              <Button variant="outline" size="sm" data-testid={`line-remove-${i}`} disabled={rows.length < 2} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>{tr('Remove')}</Button>
            </div>
          ))}
        </div>
        {linesError && <p className="ui-field-error" role="alert" data-testid="error-lines">{linesError}</p>}
        <div className="quote-lines-footer">
          <Button variant="outline" data-testid="add-line" onClick={() => (setRows((all) => [...all, blank(nextKey)]), setNextKey(nextKey + 1))}>{tr('Add line')}</Button>
          <strong data-testid="quote-total">{tr('Total {amount}', { amount: formatMoney(total, cur) })}</strong>
        </div>
      </fieldset>

      <FieldGroup>
        <Field label={tr('Notes')} id="quote-notes">
          <Textarea id="quote-notes" data-testid="quote-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <Link {...cancel} className="ui-button ui-button-outline ui-button-md" data-testid="cancel">{tr('Cancel')}</Link>
      </FormActions>
    </Form>
  )
}
