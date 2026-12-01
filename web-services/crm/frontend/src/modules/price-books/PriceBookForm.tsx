// The price book form: the entries and the bundles are text, one row per line (legacy: modules/price_books/form.rs).
import { useState } from 'react'
import { Link, type LinkProps } from '@tanstack/react-router'
import type { PriceBook } from '../../../shared/schemas'
import { tr } from '../../core/i18n'
import { Button, Field, FieldGroup, Form, FormActions, FormError, Input, Textarea } from '../../components/ui/kit'
import { formatBundles, formatEntries, parseBundles, parseEntries } from './parse'

const DEFAULT_CURRENCY = 'USD'

export interface PriceBookValues {
  name: string
  currency: string
  entries: PriceBook['entries']
  bundles: PriceBook['bundles']
}

export function PriceBookForm({ initial, submitLabel, onSave, pending, error, cancel }: { initial?: PriceBook; submitLabel: string; onSave: (v: PriceBookValues) => void; pending: boolean; error: string | null; cancel: LinkProps }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [currency, setCurrency] = useState(initial?.currency ?? DEFAULT_CURRENCY)
  const [entries, setEntries] = useState(initial ? formatEntries(initial.entries) : '')
  const [bundles, setBundles] = useState(initial ? formatBundles(initial.bundles) : '')
  const [submitted, setSubmitted] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const code = currency.trim()
  const nameError = submitted && !name.trim() ? tr('Price book name is required.') : null
  const currencyError = submitted && !(code.length === 3 && /^[A-Za-z]{3}$/.test(code)) ? tr('Use a three-letter currency code.') : null
  const entriesError = submitted && !entries.trim() ? tr('Add at least one product row.') : null
  const submit = () => {
    setSubmitted(true)
    setParseError(null)
    if (!name.trim() || currencyError !== null || !(code.length === 3 && /^[A-Za-z]{3}$/.test(code)) || !entries.trim()) return
    try {
      onSave({ name, currency, entries: parseEntries(entries), bundles: parseBundles(bundles) })
    } catch (e) {
      setParseError((e as Error).message)
    }
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Price book name')} id="pb-name" error={nameError}>
          <Input id="pb-name" data-testid="pb-name" placeholder={tr('Wholesale 2026')} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={tr('Currency code')} id="pb-currency" error={currencyError}>
          <Input id="pb-currency" data-testid="pb-currency" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value)} />
        </Field>
        <Field label={tr('Products and price tiers')} id="pb-entries" error={entriesError} description={tr('One row per product: product_id | SKU | name | min_quantity:unit_price_minor, … Every tier list starts at quantity 1; 1200 means 12.00.')}>
          <Textarea id="pb-entries" data-testid="pb-entries" rows={5} placeholder={tr('mug | MUG-01 | Travel mug | 1:1200,5:1000')} value={entries} onChange={(e) => setEntries(e.target.value)} />
        </Field>
        <Field label={tr('Bundle discounts (optional)')} id="pb-bundles" description={tr('bundle_id | name | product_id,product_id | discount_basis_points. 1000 basis points = 10%.')}>
          <Textarea id="pb-bundles" data-testid="pb-bundles" rows={3} placeholder={tr('starter | Starter set | mug,beans | 1000')} value={bundles} onChange={(e) => setBundles(e.target.value)} />
        </Field>
      </FieldGroup>
      <FormError error={parseError} />
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <Link {...cancel} className="ui-button ui-button-outline ui-button-md" data-testid="cancel">{tr('Cancel')}</Link>
      </FormActions>
    </Form>
  )
}
