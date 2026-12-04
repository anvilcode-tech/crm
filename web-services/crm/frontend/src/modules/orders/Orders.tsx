// Orders of the workspace: what a customer bought, from which seller, the lines and the status. An order that reaches "paid" books its income in Finance once
// (the server does it); the money is in minor units in the currency of the workspace.
import { Link, useNavigate } from '@tanstack/react-router'
import { Banknote, PackageCheck, Plus, ShoppingCart, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ORDER_STATUSES, PAID_STATUSES, type Customer, type Order, type OrderItem, type OrderStatus, type Product, type Seller } from '../../../shared/schemas'
import { Badge, Button, Card, DataTable, DeleteButton, DetailList, Dash, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Select, StatCard, StatGrid, Textarea, orDash, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { fmtDate, fmtMoney, tr } from '../../core/i18n'
import { useCurrentWorkspace } from '../../core/workspace'

const STATUS_LABEL: Record<OrderStatus, string> = { new: 'New', confirmed: 'Confirmed', paid: 'Paid', shipped: 'Shipped', completed: 'Completed', cancelled: 'Cancelled' }
const STATUS_TONE: Record<OrderStatus, 'secondary' | 'info' | 'success' | 'warning' | 'destructive' | 'outline'> = { new: 'secondary', confirmed: 'info', paid: 'success', shipped: 'warning', completed: 'success', cancelled: 'destructive' }
export const statusLabel = (s: OrderStatus) => tr(STATUS_LABEL[s] ?? s)
export const OrderStatusBadge = ({ status }: { status: OrderStatus }) => <Badge tone={STATUS_TONE[status] ?? 'secondary'} data-testid="order-status" data-status={status}>{statusLabel(status)}</Badge>
export const isPaid = (s: OrderStatus) => (PAID_STATUSES as readonly string[]).includes(s)
const ymd = (d: string) => fmtDate(d)

/** A plain table of orders (the customer and the seller pages); `hide` drops the column of the page it is on. */
export function OrdersTable({ rows, hide }: { rows: Order[]; hide?: 'customer' | 'seller' }) {
  return (
    <table className="ui-table" aria-label={tr('Orders')} data-testid="orders-table">
      <thead className="ui-table-header">
        <tr>
          <th className="ui-table-head">{tr('Number')}</th>
          <th className="ui-table-head">{tr('Date')}</th>
          {hide !== 'customer' && <th className="ui-table-head">{tr('Customer')}</th>}
          {hide !== 'seller' && <th className="ui-table-head">{tr('Seller')}</th>}
          <th className="ui-table-head">{tr('Status')}</th>
          <th className="ui-table-head ui-cell-number">{tr('Total')}</th>
        </tr>
      </thead>
      <tbody className="ui-table-body">
        {rows.map((o) => (
          <tr key={o.id} className="ui-table-row" data-testid="order-row" data-id={o.id}>
            <td className="ui-table-cell"><Link to="/app/orders/$id" params={{ id: o.id }} className="ui-cell-mono">{o.number}</Link></td>
            <td className="ui-table-cell">{ymd(o.ordered_on)}</td>
            {hide !== 'customer' && <td className="ui-table-cell">{orDash(o.customer_name)}</td>}
            {hide !== 'seller' && <td className="ui-table-cell">{orDash(o.seller_name)}</td>}
            <td className="ui-table-cell"><OrderStatusBadge status={o.status} /></td>
            <td className="ui-table-cell ui-cell-number">{fmtMoney(o.total_minor, o.currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const columns = (): Column<Order>[] => [
  { key: 'number', label: tr('Number'), sort: (o) => o.number, render: (o) => <span className="ui-cell-mono">{o.number}</span> },
  { key: 'date', label: tr('Date'), sort: (o) => o.ordered_on, render: (o) => ymd(o.ordered_on) },
  { key: 'customer', label: tr('Customer'), sort: (o) => (o.customer_name ?? '').toLowerCase(), render: (o) => orDash(o.customer_name) },
  { key: 'seller', label: tr('Seller'), sort: (o) => (o.seller_name ?? '').toLowerCase(), render: (o) => orDash(o.seller_name) },
  { key: 'status', label: tr('Status'), sort: (o) => ORDER_STATUSES.indexOf(o.status).toString(), facet: (o) => statusLabel(o.status), render: (o) => <OrderStatusBadge status={o.status} /> },
  { key: 'total', label: tr('Total'), sort: (o) => o.total_minor.toString().padStart(15, '0'), render: (o) => <span className="ui-cell-number">{fmtMoney(o.total_minor, o.currency)}</span> },
]

export function OrdersList() {
  const orders = useCrm<Order[]>('/orders')
  const { workspace } = useCurrentWorkspace()
  const rows = orders.data ?? []
  const currency = workspace?.currency ?? 'RUB'
  const open = rows.filter((o) => !['completed', 'cancelled'].includes(o.status)).length
  const revenue = rows.filter((o) => isPaid(o.status)).reduce((s, o) => s + o.total_minor, 0)
  return (
    <>
      <PageHeader title={tr('Orders')} description={tr('What your customers bought and where each order stands.')}>
        <LinkButton to="/app/orders/new" variant="default" data-testid="new-order"><Plus size={16} />{tr('New order')}</LinkButton>
      </PageHeader>
      {orders.isPending ? (
        <Loading what="orders" />
      ) : orders.error ? (
        <LoadError error={orders.error} />
      ) : rows.length === 0 ? (
        <EmptyState title={tr('No orders yet')} description={tr('Create the first order of this workspace.')} />
      ) : (
        <div className="stack">
          <StatGrid>
            <StatCard testid="stat-orders" label={tr('Orders')} value={rows.length} icon={<ShoppingCart size={18} />} />
            <StatCard testid="stat-open-orders" label={tr('In progress')} value={open} icon={<PackageCheck size={18} />} tone="orange" />
            <StatCard testid="stat-revenue" label={tr('Revenue')} value={fmtMoney(revenue, currency)} icon={<Banknote size={18} />} tone="success" hint={tr('Paid, shipped and completed orders')} />
          </StatGrid>
          <DataTable id="orders" label={tr('Orders')} columns={columns()} rows={rows} rowId={(o) => o.id} href={(o) => ({ to: '/app/orders/$id', params: { id: o.id } })} searchText={(o) => `${o.number} ${o.customer_name ?? ''} ${o.seller_name ?? ''} ${o.notes}`} placeholder={tr('Filter orders…')} entity="orders" />
        </div>
      )}
    </>
  )
}

export function OrderDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const remove = useAct(() => crm('DELETE', `/orders/${id}`), { ok: 'Order deleted', done: () => void navigate({ to: '/app/orders' }) })
  const order = useCrm<Order>(`/orders/${id}`, undefined, { enabled: !remove.pending })
  const move = useAct((status: string) => crm<Order>('PATCH', `/orders/${id}`, { status }), { ok: (o) => tr('Order is {status}', { status: statusLabel(o.status).toLowerCase() }) })
  if (order.isPending) return <Loading what="order" />
  if (order.error) return <LoadError error={order.error} />
  const o = order.data
  return (
    <>
      <PageHeader title={o.number} description={tr('Order details')}>
        <LinkButton to="/app/orders">{tr('Back')}</LinkButton>
        <LinkButton to="/app/orders/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this order? Its finance entries stay.')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card data-testid="order-detail">
        <DetailList
          rows={[
            [tr('Status'), <OrderStatusBadge status={o.status} />],
            [tr('Date'), ymd(o.ordered_on)],
            [tr('Customer'), o.customer_id ? <Link to="/app/customers/$id" params={{ id: o.customer_id }}>{o.customer_name}</Link> : <Dash />],
            [tr('Seller'), o.seller_id ? <Link to="/app/sellers/$id" params={{ id: o.seller_id }}>{o.seller_name}</Link> : <Dash />],
            [tr('Total'), <strong data-testid="order-total">{fmtMoney(o.total_minor, o.currency)}</strong>],
            [tr('Notes'), o.notes.trim() ? <span className="pre-wrap">{o.notes}</span> : <Dash />],
          ]}
        />
      </Card>
      <div className="crm-status-steps" role="group" aria-label={tr('Change the status')} data-testid="order-steps">
        {ORDER_STATUSES.map((s) => (
          <Button key={s} size="sm" variant={s === o.status ? 'default' : 'outline'} disabled={s === o.status || move.pending} data-testid={`status-${s}`} onClick={() => move.run(s)}>{statusLabel(s)}</Button>
        ))}
      </div>
      <PageHeader title={tr('Items')} />
      <Card>
        <table className="ui-table" aria-label={tr('Items')} data-testid="order-items">
          <thead className="ui-table-header">
            <tr><th className="ui-table-head">{tr('Item')}</th><th className="ui-table-head ui-cell-number">{tr('Quantity')}</th><th className="ui-table-head ui-cell-number">{tr('Price')}</th><th className="ui-table-head ui-cell-number">{tr('Sum')}</th></tr>
          </thead>
          <tbody className="ui-table-body">
            {o.items.map((it, i) => (
              <tr key={i} className="ui-table-row">
                <td className="ui-table-cell">{it.name}</td>
                <td className="ui-table-cell ui-cell-number">{it.quantity}</td>
                <td className="ui-table-cell ui-cell-number">{fmtMoney(Math.round(it.unit_price * 100), o.currency)}</td>
                <td className="ui-table-cell ui-cell-number">{fmtMoney(Math.round(it.unit_price * 100) * it.quantity, o.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  )
}

type Line = { key: number; product_id: string; name: string; quantity: string; unit_price: string }
let lineKey = 0
const toLine = (it?: OrderItem): Line => ({ key: ++lineKey, product_id: it?.product_id ?? '', name: it?.name ?? '', quantity: String(it?.quantity ?? 1), unit_price: it ? String(it.unit_price) : '' })
const lineMinor = (l: Line) => Math.round((Number(l.unit_price) || 0) * 100) * Math.max(0, Math.trunc(Number(l.quantity) || 0))

export function OrderForm({ initial, customerId, onSave, pending, error, submitLabel, cancel }: { initial?: Order; customerId?: string; onSave: (body: object) => void; pending: boolean; error: string | null; submitLabel: string; cancel: () => void }) {
  const { workspace } = useCurrentWorkspace()
  const currency = initial?.currency ?? workspace?.currency ?? 'RUB'
  const customers = useCrm<Customer[]>('/customers')
  const sellers = useCrm<Seller[]>('/sellers')
  const products = useCrm<Product[]>('/products')
  const [customer, setCustomer] = useState(initial?.customer_id ?? customerId ?? '')
  const [seller, setSeller] = useState(initial?.seller_id ?? '')
  const [status, setStatus] = useState<string>(initial?.status ?? 'new')
  const [date, setDate] = useState(initial?.ordered_on ?? new Date().toISOString().slice(0, 10))
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [lines, setLines] = useState<Line[]>(() => (initial?.items.length ? initial.items.map(toLine) : [toLine()]))
  const [submitted, setSubmitted] = useState(false)
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const pick = (key: number, productId: string) => {
    const p = products.data?.find((x) => x.id === productId)
    set(key, p ? { product_id: p.id, name: p.name, unit_price: String(p.price) } : { product_id: '' })
  }
  const bad = lines.some((l) => !l.name.trim() || !(Number(l.quantity) >= 1) || !(Number(l.unit_price) >= 0) || l.unit_price.trim() === '')
  const total = lines.reduce((s, l) => s + lineMinor(l), 0)
  const submit = () => {
    setSubmitted(true)
    if (bad) return
    onSave({
      customer_id: customer || null,
      seller_id: seller || null,
      status,
      ordered_on: date,
      notes,
      items: lines.map((l) => ({ product_id: l.product_id || null, name: l.name.trim(), quantity: Math.trunc(Number(l.quantity)), unit_price: Number(l.unit_price) })),
    })
  }
  const productOptions = [{ value: '', label: tr('Custom item') }, ...(products.data ?? []).map((p) => ({ value: p.id, label: p.name }))]
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Customer')} id="order-customer"><Select id="order-customer" data-testid="order-customer" value={customer} onChange={(e) => setCustomer(e.target.value)} options={[{ value: '', label: tr('No customer') }, ...(customers.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} /></Field>
        <Field label={tr('Seller')} id="order-seller"><Select id="order-seller" data-testid="order-seller" value={seller} onChange={(e) => setSeller(e.target.value)} options={[{ value: '', label: tr('No seller') }, ...(sellers.data ?? []).filter((s) => s.active || s.id === seller).map((s) => ({ value: s.id, label: s.name }))]} /></Field>
        <Field label={tr('Status')} id="order-status"><Select id="order-status" data-testid="order-status-select" value={status} onChange={(e) => setStatus(e.target.value)} options={ORDER_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))} /></Field>
        <Field label={tr('Date')} id="order-date"><Input id="order-date" data-testid="order-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </FieldGroup>
      <div className="quote-lines" data-testid="order-lines">
        {lines.map((l, i) => (
          <div className="order-line" key={l.key} data-testid="order-line">
            <Select aria-label={tr('Product')} data-testid={`line-product-${i}`} value={l.product_id} onChange={(e) => pick(l.key, e.target.value)} options={productOptions} />
            <Input aria-label={tr('Item')} data-testid={`line-name-${i}`} placeholder={tr('Item')} value={l.name} onChange={(e) => set(l.key, { name: e.target.value })} />
            <Input aria-label={tr('Quantity')} data-testid={`line-qty-${i}`} type="number" min={1} step={1} value={l.quantity} onChange={(e) => set(l.key, { quantity: e.target.value })} />
            <Input aria-label={tr('Price')} data-testid={`line-price-${i}`} type="number" min={0} step="0.01" placeholder="0.00" value={l.unit_price} onChange={(e) => set(l.key, { unit_price: e.target.value })} />
            <span className="quote-line-total">{fmtMoney(lineMinor(l), currency)}</span>
            <Button variant="ghost" size="icon" aria-label={tr('Remove')} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 size={16} /></Button>
          </div>
        ))}
        <div className="quote-lines-footer">
          <Button variant="outline" size="sm" data-testid="add-line" onClick={() => setLines((ls) => [...ls, toLine()])}><Plus size={14} />{tr('Add item')}</Button>
          <strong data-testid="order-form-total">{tr('Total')}: {fmtMoney(total, currency)}</strong>
        </div>
        {submitted && bad && <p className="ui-field-error" role="alert">{tr('Every item needs a name, a quantity of at least 1 and a price.')}</p>}
      </div>
      <Field label={tr('Notes')} id="order-notes"><Textarea id="order-notes" data-testid="order-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <Button variant="outline" data-testid="cancel" onClick={cancel}>{tr('Cancel')}</Button>
      </FormActions>
    </Form>
  )
}

export function NewOrder({ customerId }: { customerId?: string }) {
  const navigate = useNavigate()
  const create = useAct((body: object) => crm<Order>('POST', '/orders', body), { ok: (o) => tr('Order {number} created', { number: o.number }), quiet: true, done: (o) => void navigate({ to: '/app/orders/$id', params: { id: o.id } }) })
  return (
    <>
      <PageHeader title={tr('New order')} description={tr('Pick the customer, the seller and the items.')} />
      <OrderForm customerId={customerId} onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Create order')} cancel={() => history.back()} />
    </>
  )
}

export function EditOrder({ id }: { id: string }) {
  const order = useCrm<Order>(`/orders/${id}`)
  const navigate = useNavigate()
  const save = useAct((body: object) => crm<Order>('PUT', `/orders/${id}`, body), { ok: 'Order updated', quiet: true, done: () => void navigate({ to: '/app/orders/$id', params: { id } }) })
  return (
    <>
      <PageHeader title={tr('Edit order')} description={order.data?.number} />
      {order.isPending ? <Loading what="order" /> : order.error ? <LoadError error={order.error} /> : <OrderForm initial={order.data} onSave={save.run} pending={save.pending} error={save.error} submitLabel={tr('Save changes')} cancel={() => void navigate({ to: '/app/orders/$id', params: { id } })} />}
    </>
  )
}
