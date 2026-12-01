// The products screens (legacy: pages/inventory; the URL is /app/inventory, the label is "Products").
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { LayoutGrid, List, Package, PackageCheck, PackageX, TriangleAlert } from 'lucide-react'
import type { Product } from '../../../shared/schemas'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { Badge, Card, DataTable, DeleteButton, DetailList, EmptyState, LinkButton, LoadError, Loading, PageHeader, StatCard, StatGrid, orDash, type Column } from '../../components/ui/kit'
import { StockBadge, formatPrice, short, stockLabel, stockLook } from './common'
import { ProductForm, type ProductValues } from './ProductForm'

const hueFor = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)

function ProductCards({ products }: { products: Product[] }) {
  return (
    <div className="ui-product-grid" data-testid="product-grid">
      {products.map((p) => (
        <article key={p.id} className="ui-product-card" data-testid="product-card" style={{ ['--hue' as string]: hueFor(p.name) }}>
          <div className="ui-product-media"><Package size={44} /></div>
          <div className="ui-product-body">
            <Link to="/app/inventory/$id" params={{ id: p.id }} className="ui-product-name ui-resource-link">{p.name}</Link>
            <span className="ui-person-sub ui-cell-mono">{p.sku}</span>
            <p className="ui-cell-muted">{short(p.description, 70)}</p>
            <div className="ui-product-meta">
              <span className="ui-product-price">{formatPrice(p.price)}</span>
              <span className={`ui-badge ui-badge-${stockLook(p.stock_status).tone}`}>{stockLook(p.stock_status).icon}{stockLabel(p.stock_status)}</span>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}

export function ProductList() {
  const q = useCrm<Product[]>('/products')
  const [mode, setMode] = useState<'table' | 'grid'>('table')
  const rows = q.data ?? []
  const columns: Column<Product>[] = [
    {
      key: 'product',
      label: tr('Product'),
      render: (p) => (
        <span className="ui-person-text">
          <span className="ui-person-name">{p.name}</span>
          <span className="ui-person-sub ui-cell-mono">{p.sku}</span>
        </span>
      ),
      sort: (p) => p.name.toLowerCase(),
    },
    { key: 'description', label: tr('Description'), render: (p) => <span className="muted">{p.description.trim() ? short(p.description, 56) : '—'}</span> },
    { key: 'price', label: tr('Price'), render: (p) => <span className="ui-cell-number">{formatPrice(p.price)}</span>, sort: (p) => p.price },
    { key: 'stock', label: tr('Stock'), render: (p) => <StockBadge status={p.stock_status} />, sort: (p) => p.stock_status, facet: (p) => stockLabel(p.stock_status) },
  ]
  const count = (s: string) => rows.filter((p) => p.stock_status === s).length
  const catalog = rows.reduce((sum, p) => sum + p.price, 0)
  return (
    <>
      <PageHeader title={tr('Products')} description={tr('What your team sells and keeps in stock.')}>
        <div className="ui-segmented" role="group" aria-label={tr('View')}>
          <button type="button" className="ui-segmented-item" data-testid="view-table" data-active={mode === 'table'} onClick={() => setMode('table')}><List size={15} />{tr('Table')}</button>
          <button type="button" className="ui-segmented-item" data-testid="view-grid" data-active={mode === 'grid'} onClick={() => setMode('grid')}><LayoutGrid size={15} />{tr('Grid')}</button>
        </div>
        <LinkButton to="/app/price-books">{tr('Price books')}</LinkButton>
        <LinkButton to="/app/inventory/new" variant="default" data-testid="new-product">{tr('New product')}</LinkButton>
      </PageHeader>
      {q.isPending && <Loading what="products" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && rows.length === 0 && <EmptyState title={tr('No products yet')} description={tr('Create the first product to get started.')} />}
      {q.data && rows.length > 0 && (
        <div className="stack">
          <StatGrid>
            <StatCard label={tr('Products')} value={rows.length} icon={<Package size={18} />} hint={tr('Catalog value {value}', { value: catalog.toFixed(2) })} testid="stat-products" />
            <StatCard label={tr('In stock')} value={count('in_stock')} icon={<PackageCheck size={18} />} tone="success" />
            <StatCard label={tr('Low stock')} value={count('low_stock')} icon={<TriangleAlert size={18} />} tone="warning" />
            <StatCard label={tr('Out of stock')} value={count('out_of_stock')} icon={<PackageX size={18} />} tone="destructive" />
          </StatGrid>
          {mode === 'table' ? (
            <DataTable id="products" label={tr('Products')} columns={columns} rows={rows} rowId={(p) => p.id} href={(p) => ({ to: '/app/inventory/$id', params: { id: p.id } })} searchText={(p) => `${p.name} ${p.sku} ${p.description}`} placeholder={tr('Filter products…')} entity="products" />
          ) : (
            <ProductCards products={rows} />
          )}
        </div>
      )}
    </>
  )
}

export function ProductDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<Product>(`/products/${id}`)
  const remove = useAct(() => crm('DELETE', `/products/${id}`), { ok: 'Product deleted', done: () => void navigate({ to: '/app/inventory' }), quiet: true })
  if (q.isPending) return <Loading what="product" />
  if (q.error) return <LoadError error={q.error} />
  const p = q.data!
  return (
    <>
      <PageHeader title={p.name} description={tr('Product details')}>
        <Badge data-testid="stock-status-badge">{stockLabel(p.stock_status)}</Badge>
        <LinkButton to="/app/inventory">{tr('Back')}</LinkButton>
        <LinkButton to="/app/inventory/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this product?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card>
        <DetailList rows={[[tr('SKU'), p.sku], [tr('Price'), formatPrice(p.price)], [tr('Description'), orDash(p.description)]]} />
      </Card>
      {remove.error && <p role="alert" className="ui-field-error">{remove.error}</p>}
    </>
  )
}

export function ProductNew() {
  const navigate = useNavigate()
  const create = useAct((v: ProductValues) => crm<Product>('POST', '/products', v), { ok: 'Product created', done: (p) => void navigate({ to: '/app/inventory/$id', params: { id: p.id } }), quiet: true })
  return (
    <>
      <PageHeader title={tr('New product')} description={tr('Add a product to the catalog.')} />
      <ProductForm submitLabel={tr('Create product')} onSave={(v) => create.run(v)} pending={create.pending} error={create.error} cancel={{ to: '/app/inventory' }} />
    </>
  )
}

export function ProductEdit({ id }: { id: string }) {
  const navigate = useNavigate()
  const q = useCrm<Product>(`/products/${id}`)
  const save = useAct((v: ProductValues) => crm<Product>('PUT', `/products/${id}`, v), { ok: 'Product updated', done: (p) => void navigate({ to: '/app/inventory/$id', params: { id: p.id } }), quiet: true })
  return (
    <>
      <PageHeader title={tr('Edit product')} description={tr('Update this product.')} />
      {q.isPending && <Loading what="product" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && <ProductForm initial={q.data} submitLabel={tr('Save changes')} onSave={(v) => save.run(v)} pending={save.pending} error={save.error} cancel={{ to: '/app/inventory/$id', params: { id } }} />}
    </>
  )
}
