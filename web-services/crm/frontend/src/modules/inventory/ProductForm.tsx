import { useState } from 'react'
import { Link, type LinkProps } from '@tanstack/react-router'
import type { Product } from '../../../shared/schemas'
import { tr } from '../../core/i18n'
import { Button, Field, FieldGroup, Form, FormActions, FormError, Input, Select, Textarea } from '../../components/ui/kit'
import { STOCK_STATUSES } from './common'

const DEFAULT_STOCK = 'in_stock'

export interface ProductValues {
  name: string
  sku: string
  description: string
  price: number
  stock_status: string
}

export function ProductForm({ initial, submitLabel, onSave, pending, error, cancel }: { initial?: Product; submitLabel: string; onSave: (v: ProductValues) => void; pending: boolean; error: string | null; cancel: LinkProps }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [sku, setSku] = useState(initial?.sku ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [price, setPrice] = useState(initial ? initial.price.toFixed(2) : '')
  const [stock, setStock] = useState<string>(initial?.stock_status ?? DEFAULT_STOCK)
  const [submitted, setSubmitted] = useState(false)
  const n = Number(price.trim())
  const priceBad = price.trim() === '' || !Number.isFinite(n) || n < 0
  const nameError = submitted && !name.trim() ? tr('Name is required.') : null
  const skuError = submitted && !sku.trim() ? tr('SKU is required.') : null
  const priceError = submitted && priceBad ? tr('Enter a price of 0 or more.') : null
  const submit = () => {
    setSubmitted(true)
    if (!name.trim() || !sku.trim() || priceBad) return
    onSave({ name, sku, description, price: n, stock_status: stock })
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Name')} id="product-name" error={nameError}>
          <Input id="product-name" data-testid="product-name" placeholder={tr('Widget')} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={tr('SKU')} id="product-sku" error={skuError}>
          <Input id="product-sku" data-testid="product-sku" placeholder={tr('W-100')} value={sku} onChange={(e) => setSku(e.target.value)} />
        </Field>
        <Field label={tr('Description')} id="product-description">
          <Textarea id="product-description" data-testid="product-description" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={tr('Price')} id="product-price" error={priceError}>
          <Input id="product-price" data-testid="product-price" type="number" min="0" step="0.01" placeholder={tr('0.00')} value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label={tr('Stock status')} id="product-stock">
          <Select id="product-stock" data-testid="product-stock" value={stock} onChange={(e) => setStock(e.target.value)} options={STOCK_STATUSES.map(([value, label]) => ({ value, label: tr(label) }))} />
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
