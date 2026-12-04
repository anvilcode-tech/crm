// Sellers of the workspace: the people who sell, their commission percent, and what they brought (orders, the revenue of their paid orders and the commission on it).
import { useNavigate } from '@tanstack/react-router'
import { BadgePercent, Banknote, Plus, UserRound } from 'lucide-react'
import { useState } from 'react'
import type { Order, Seller } from '../../../shared/schemas'
import { Badge, Button, Card, DataTable, DeleteButton, DetailList, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Person, StatCard, StatGrid, orDash, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { fmtMoney, fmtNumber, tr } from '../../core/i18n'
import { useCurrentWorkspace } from '../../core/workspace'
import { OrdersTable } from '../orders/Orders'

const columns = (currency: string): Column<Seller>[] => [
  { key: 'name', label: tr('Seller'), sort: (s) => s.name.toLowerCase(), render: (s) => <Person name={s.name} sub={s.email} /> },
  { key: 'active', label: tr('Status'), facet: (s) => (s.active ? tr('Active') : tr('Inactive')), render: (s) => <Badge tone={s.active ? 'success' : 'secondary'}>{s.active ? tr('Active') : tr('Inactive')}</Badge> },
  { key: 'orders', label: tr('Orders'), sort: (s) => s.orders.toString().padStart(9, '0'), render: (s) => <span className="ui-cell-number">{s.orders}</span> },
  { key: 'revenue', label: tr('Revenue'), sort: (s) => s.revenue_minor.toString().padStart(15, '0'), render: (s) => <span className="ui-cell-number">{fmtMoney(s.revenue_minor, currency)}</span> },
  { key: 'commission', label: tr('Commission'), sort: (s) => s.commission_minor.toString().padStart(15, '0'), render: (s) => <span className="ui-cell-number">{fmtMoney(s.commission_minor, currency)} · {fmtNumber(s.commission_percent)}%</span> },
]

export function SellersList() {
  const sellers = useCrm<Seller[]>('/sellers')
  const currency = useCurrentWorkspace().workspace?.currency ?? 'RUB'
  const rows = sellers.data ?? []
  const revenue = rows.reduce((s, x) => s + x.revenue_minor, 0)
  const commission = rows.reduce((s, x) => s + x.commission_minor, 0)
  return (
    <>
      <PageHeader title={tr('Sellers')} description={tr('Who sells, what they brought and what they earned.')}>
        <LinkButton to="/app/sellers/new" variant="default" data-testid="new-seller"><Plus size={16} />{tr('New seller')}</LinkButton>
      </PageHeader>
      {sellers.isPending ? (
        <Loading what="sellers" />
      ) : sellers.error ? (
        <LoadError error={sellers.error} />
      ) : rows.length === 0 ? (
        <EmptyState title={tr('No sellers yet')} description={tr('Add the people who sell, then pick them on the orders.')} />
      ) : (
        <div className="stack">
          <StatGrid>
            <StatCard testid="stat-sellers" label={tr('Active sellers')} value={rows.filter((s) => s.active).length} icon={<UserRound size={18} />} />
            <StatCard testid="stat-seller-revenue" label={tr('Revenue')} value={fmtMoney(revenue, currency)} icon={<Banknote size={18} />} tone="success" />
            <StatCard testid="stat-commission" label={tr('Commission')} value={fmtMoney(commission, currency)} icon={<BadgePercent size={18} />} tone="orange" />
          </StatGrid>
          <DataTable id="sellers" label={tr('Sellers')} columns={columns(currency)} rows={rows} rowId={(s) => s.id} href={(s) => ({ to: '/app/sellers/$id', params: { id: s.id } })} searchText={(s) => `${s.name} ${s.email} ${s.phone}`} placeholder={tr('Filter sellers…')} entity="sellers" />
        </div>
      )}
    </>
  )
}

export function SellerDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const currency = useCurrentWorkspace().workspace?.currency ?? 'RUB'
  const remove = useAct(() => crm('DELETE', `/sellers/${id}`), { ok: 'Seller deleted', done: () => void navigate({ to: '/app/sellers' }) })
  const seller = useCrm<Seller>(`/sellers/${id}`, undefined, { enabled: !remove.pending })
  const orders = useCrm<Order[]>('/orders', undefined, { enabled: !remove.pending })
  if (seller.isPending) return <Loading what="seller" />
  if (seller.error) return <LoadError error={seller.error} />
  const s = seller.data
  const mine = (orders.data ?? []).filter((o) => o.seller_id === id)
  return (
    <>
      <PageHeader title={s.name} description={tr('Seller details')}>
        <LinkButton to="/app/sellers">{tr('Back')}</LinkButton>
        <LinkButton to="/app/sellers/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this seller? The orders stay without a seller.')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <StatGrid>
        <StatCard label={tr('Orders')} value={s.orders} />
        <StatCard label={tr('Revenue')} value={fmtMoney(s.revenue_minor, currency)} tone="success" />
        <StatCard label={tr('Commission')} value={fmtMoney(s.commission_minor, currency)} hint={`${fmtNumber(s.commission_percent)}%`} tone="orange" />
      </StatGrid>
      <Card data-testid="seller-detail"><DetailList rows={[[tr('Email'), orDash(s.email)], [tr('Phone'), orDash(s.phone)], [tr('Status'), s.active ? tr('Active') : tr('Inactive')]]} /></Card>
      <PageHeader title={tr('Orders')} />
      {mine.length === 0 ? <EmptyState title={tr('No orders yet')} /> : <Card><OrdersTable rows={mine} hide="seller" /></Card>}
    </>
  )
}

function SellerForm({ initial, onSave, pending, error, submitLabel, cancel }: { initial?: Seller; onSave: (b: object) => void; pending: boolean; error: string | null; submitLabel: string; cancel: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [email, setEmail] = useState(initial?.email ?? '')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [pct, setPct] = useState(String(initial?.commission_percent ?? 0))
  const [active, setActive] = useState(initial?.active ?? true)
  const [submitted, setSubmitted] = useState(false)
  const nameError = submitted && !name.trim() ? tr('Name is required.') : null
  const n = Number(pct)
  const pctError = submitted && !(n >= 0 && n <= 100) ? tr('Commission must be between 0 and 100') : null
  return (
    <Form onSubmit={() => (setSubmitted(true), name.trim() && n >= 0 && n <= 100 && onSave({ name, email, phone, commission_percent: n, active }))}>
      <FieldGroup>
        <Field label={tr('Full name')} id="seller-name" error={nameError}><Input id="seller-name" data-testid="seller-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tr('Email')} id="seller-email"><Input id="seller-email" data-testid="seller-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label={tr('Phone')} id="seller-phone"><Input id="seller-phone" data-testid="seller-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label={tr('Commission, %')} id="seller-pct" error={pctError}><Input id="seller-pct" data-testid="seller-pct" type="number" min={0} max={100} step="0.5" value={pct} onChange={(e) => setPct(e.target.value)} /></Field>
        <label className="crm-check"><input type="checkbox" data-testid="seller-active" checked={active} onChange={(e) => setActive(e.target.checked)} /> {tr('Active')}</label>
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <Button variant="outline" data-testid="cancel" onClick={cancel}>{tr('Cancel')}</Button>
      </FormActions>
    </Form>
  )
}

export function NewSeller() {
  const navigate = useNavigate()
  const create = useAct((b: object) => crm<Seller>('POST', '/sellers', b), { ok: 'Seller added', quiet: true, done: (s) => void navigate({ to: '/app/sellers/$id', params: { id: s.id } }) })
  return (
    <>
      <PageHeader title={tr('New seller')} description={tr('A person who sells, with the commission they get.')} />
      <SellerForm onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Add seller')} cancel={() => void navigate({ to: '/app/sellers' })} />
    </>
  )
}

export function EditSeller({ id }: { id: string }) {
  const seller = useCrm<Seller>(`/sellers/${id}`)
  const navigate = useNavigate()
  const save = useAct((b: object) => crm<Seller>('PUT', `/sellers/${id}`, b), { ok: 'Seller updated', quiet: true, done: () => void navigate({ to: '/app/sellers/$id', params: { id } }) })
  return (
    <>
      <PageHeader title={tr('Edit seller')} />
      {seller.isPending ? <Loading what="seller" /> : seller.error ? <LoadError error={seller.error} /> : <SellerForm initial={seller.data} onSave={save.run} pending={save.pending} error={save.error} submitLabel={tr('Save changes')} cancel={() => void navigate({ to: '/app/sellers/$id', params: { id } })} />}
    </>
  )
}
