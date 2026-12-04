// Customers of the workspace (the former customers): companies or people you sell to, each with its contacts and its orders.
import { useNavigate } from '@tanstack/react-router'
import { Building2, Eye, Store } from 'lucide-react'
import { useState } from 'react'
import type { Customer, CustomerContact, Order } from '../../../shared/schemas'
import { OrdersTable } from '../orders/Orders'
import { Button, Card, CardHeader, DataTable, DeleteButton, DetailList, Dash, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Textarea, Person, orDash, StatCard, StatGrid, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'

const columns = (): Column<Customer>[] => [
  { key: 'name', label: tr('Customer'), sort: (a) => a.name.toLowerCase(), render: (a) => <Person name={a.name} sub={a.website.trim()} /> },
  { key: 'industry', label: tr('Industry'), sort: (a) => a.industry.toLowerCase(), facet: (a) => a.industry.trim(), render: (a) => orDash(a.industry.trim()) },
  { key: 'email', label: tr('Email'), sort: (a) => a.email.toLowerCase(), render: (a) => orDash(a.email.trim()) },
  { key: 'phone', label: tr('Phone'), render: (a) => (a.phone.trim() ? <span style={{ fontFamily: 'var(--font-mono)' }}>{a.phone.trim()}</span> : <Dash />) },
]

export function CustomersList() {
  const customers = useCrm<Customer[]>('/customers')
  const rows = customers.data ?? []
  const industries = new Set(rows.map((a) => a.industry.trim()).filter(Boolean)).size
  const withWebsite = rows.filter((a) => a.website.trim()).length
  return (
    <>
      <PageHeader title={tr('Customers')} description={tr('Companies and people you sell to.')}>
        <LinkButton to="/app/customers/new" variant="default" data-testid="new-customer">{tr('New customer')}</LinkButton>
      </PageHeader>
      {customers.isPending ? (
        <Loading what="customers" />
      ) : customers.error ? (
        <LoadError error={customers.error} />
      ) : rows.length === 0 ? (
        <EmptyState title={tr('No customers yet')} description={tr('Add the first customer of this workspace.')} />
      ) : (
        <div className="stack">
          <StatGrid>
            <StatCard testid="stat-customers" label={tr('Customers')} value={rows.length} icon={<Building2 size={18} />} />
            <StatCard testid="stat-industries" label={tr('Industries')} value={industries} icon={<Store size={18} />} tone="info" />
            <StatCard testid="stat-website" label={tr('With a website')} value={withWebsite} icon={<Eye size={18} />} tone="success" />
          </StatGrid>
          <DataTable id="customers" label={tr('Customers')} columns={columns()} rows={rows} rowId={(a) => a.id} href={(a) => ({ to: '/app/customers/$id', params: { id: a.id } })} searchText={(a) => `${a.name} ${a.industry} ${a.website} ${a.phone} ${a.email}`} placeholder={tr('Filter customers…')} entity="customers" />
        </div>
      )}
    </>
  )
}

export function CustomerDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const remove = useAct(() => crm('DELETE', `/customers/${id}`), { ok: 'Customer deleted', done: () => void navigate({ to: '/app/customers' }) })
  const customer = useCrm<Customer>(`/customers/${id}`, undefined, { enabled: !remove.pending }) // not asked again while it is being deleted (it would answer 404)
  const people = useCrm<CustomerContact[]>(`/customers/${id}/contacts`, undefined, { enabled: !remove.pending })
  const orders = useCrm<Order[]>(`/customers/${id}/orders`, undefined, { enabled: !remove.pending })
  const removePerson = useAct((cid: string) => crm('DELETE', `/customers/${id}/contacts/${cid}`), { ok: 'Contact removed' })
  const [asking, setAsking] = useState<string | null>(null)
  if (customer.isPending) return <Loading what="customer" />
  if (customer.error) return <LoadError error={customer.error} />
  const a = customer.data
  return (
    <>
      <PageHeader title={a.name} description={tr('Customer details')}>
        <LinkButton to="/app/customers">{tr('Back')}</LinkButton>
        <LinkButton to="/app/customers/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this customer and its contacts?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card data-testid="customer-detail"><DetailList rows={[[tr('Name'), a.name], [tr('Email'), orDash(a.email)], [tr('Industry'), orDash(a.industry)], [tr('Website'), orDash(a.website)], [tr('Phone'), orDash(a.phone)], [tr('Notes'), a.notes.trim() ? <span className="pre-wrap">{a.notes}</span> : <Dash />]]} /></Card>
      <PageHeader title={tr('Orders')} description={tr('What this customer bought.')}>
        <LinkButton to="/app/orders/new" search={{ customer: id }} variant="default" data-testid="customer-new-order">{tr('New order')}</LinkButton>
      </PageHeader>
      {orders.isPending ? <Loading what="orders" /> : orders.error ? <LoadError error={orders.error} /> : orders.data.length === 0 ? <EmptyState title={tr('No orders yet')} /> : <Card><OrdersTable rows={orders.data} hide="customer" /></Card>}
      <PageHeader title={tr('Contacts')} description={tr('People at this customer.')}>
        <LinkButton to="/app/customers/$id/contacts/new" params={{ id }} variant="default" data-testid="add-contact">{tr('Add contact')}</LinkButton>
      </PageHeader>
      {people.isPending ? (
        <Loading what="contacts" />
      ) : people.error ? (
        <LoadError error={people.error} />
      ) : people.data.length === 0 ? (
        <EmptyState title={tr('No contacts yet')} />
      ) : (
        <Card>
          <table className="ui-table" aria-label={tr('Contacts')} data-testid="customer-contacts">
            <thead className="ui-table-header">
              <tr><th className="ui-table-head">{tr('Name')}</th><th className="ui-table-head">{tr('Email')}</th><th className="ui-table-head">{tr('Title')}</th><th className="ui-table-head">{tr('Phone')}</th><th className="ui-table-head" /></tr>
            </thead>
            <tbody className="ui-table-body">
              {people.data.map((p) => (
                <tr key={p.id} className="ui-table-row" data-testid="customer-contact" data-id={p.id}>
                  <td className="ui-table-cell">{p.name}</td>
                  <td className="ui-table-cell">{p.email}</td>
                  <td className="ui-table-cell">{orDash(p.title)}</td>
                  <td className="ui-table-cell">{orDash(p.phone)}</td>
                  <td className="ui-table-cell">
                    {asking === p.id ? (
                      <span className="ui-page-actions" role="group" aria-label={tr('Remove this contact?')}>
                        <Button size="sm" variant="destructive" data-testid="remove-confirm" onClick={() => (setAsking(null), removePerson.run(p.id))}>{tr('Remove')}</Button>
                        <Button size="sm" variant="outline" data-testid="remove-cancel" onClick={() => setAsking(null)}>{tr('Cancel')}</Button>
                      </span>
                    ) : (
                      <Button size="sm" variant="outline" data-testid="remove-contact" disabled={removePerson.pending} onClick={() => setAsking(p.id)}>{tr('Remove')}</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  )
}

export function CustomerForm({ initial, onSave, pending, error, submitLabel, cancelTo }: { initial?: Customer; onSave: (body: Record<string, string>) => void; pending: boolean; error: string | null; submitLabel: string; cancelTo: { to: '/app/customers' } | { to: '/app/customers/$id'; params: { id: string } } }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [industry, setIndustry] = useState(initial?.industry ?? '')
  const [website, setWebsite] = useState(initial?.website ?? '')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [email, setEmail] = useState(initial?.email ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [submitted, setSubmitted] = useState(false)
  const emailError = submitted && email.trim() && !email.includes('@') ? tr('Enter a valid email address.') : null
  const nameError = submitted && !name.trim() ? tr('Customer name is required.') : null
  return (
    <Form onSubmit={() => (setSubmitted(true), name.trim() && !emailError && onSave({ name, industry, website, phone, email, notes }))}>
      <FieldGroup>
        <Field label={tr('Customer name')} id="customer-name" error={nameError}><Input id="customer-name" data-testid="customer-name" placeholder={tr('Analytical Engines')} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tr('Industry')} id="customer-industry"><Input id="customer-industry" data-testid="customer-industry" placeholder={tr('Technology')} value={industry} onChange={(e) => setIndustry(e.target.value)} /></Field>
        <Field label={tr('Website')} id="customer-website"><Input id="customer-website" data-testid="customer-website" type="url" placeholder={tr('https://example.com')} value={website} onChange={(e) => setWebsite(e.target.value)} /></Field>
        <Field label={tr('Phone')} id="customer-phone"><Input id="customer-phone" data-testid="customer-phone" type="tel" placeholder={tr('+1 555 0100')} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label={tr('Email')} id="customer-email" error={emailError}><Input id="customer-email" data-testid="customer-email" type="email" placeholder={tr('name@example.com')} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label={tr('Notes')} id="customer-notes"><Textarea id="customer-notes" data-testid="customer-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <LinkButton {...cancelTo} data-testid="cancel">{tr('Cancel')}</LinkButton>
      </FormActions>
    </Form>
  )
}

export function NewCustomer() {
  const navigate = useNavigate()
  const create = useAct((body: Record<string, string>) => crm<Customer>('POST', '/customers', body), { ok: 'Customer created', quiet: true, done: (a) => void navigate({ to: '/app/customers/$id', params: { id: a.id } }) })
  return (
    <>
      <PageHeader title={tr('New customer')} description={tr('Add a company or a person you sell to.')} />
      <CustomerForm onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Create customer')} cancelTo={{ to: '/app/customers' }} />
    </>
  )
}

export function EditCustomer({ id }: { id: string }) {
  const customer = useCrm<Customer>(`/customers/${id}`)
  const navigate = useNavigate()
  const save = useAct((body: Record<string, string>) => crm<Customer>('PUT', `/customers/${id}`, body), { ok: 'Customer updated', quiet: true, done: () => void navigate({ to: '/app/customers/$id', params: { id } }) })
  return (
    <>
      <PageHeader title={tr('Edit customer')} description={tr('Update this customer.')} />
      {customer.isPending ? <Loading what="customer" /> : customer.error ? <LoadError error={customer.error} /> : <CustomerForm initial={customer.data} onSave={save.run} pending={save.pending} error={save.error} submitLabel={tr('Save changes')} cancelTo={{ to: '/app/customers/$id', params: { id } }} />}
    </>
  )
}

/** /customers/$id/contacts/new: adds a person to the customer. */
export function NewCustomerContact({ id }: { id: string }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [title, setTitle] = useState('')
  const [phone, setPhone] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const create = useAct((body: Record<string, string>) => crm<CustomerContact>('POST', `/customers/${id}/contacts`, body), { ok: 'Contact added', quiet: true, done: () => void navigate({ to: '/app/customers/$id', params: { id } }) })
  const nameError = submitted && !name.trim() ? tr('Name is required.') : null
  const emailError = submitted && !email.includes('@') ? tr('Enter a valid email address.') : null
  return (
    <>
      <PageHeader title={tr('Add customer contact')} description={tr('Add a person to this customer.')} />
      <Form onSubmit={() => (setSubmitted(true), name.trim() && email.includes('@') && create.run({ name, email, title, phone }))}>
        <FieldGroup>
          <Field label={tr('Full name')} id="ac-name" error={nameError}><Input id="ac-name" data-testid="ac-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={tr('Email')} id="ac-email" error={emailError}><Input id="ac-email" data-testid="ac-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label={tr('Job title')} id="ac-title"><Input id="ac-title" data-testid="ac-title" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label={tr('Phone')} id="ac-phone"><Input id="ac-phone" data-testid="ac-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        </FieldGroup>
        <FormError error={create.error} />
        <FormActions>
          <Button type="submit" data-testid="submit" loading={create.pending}>{tr('Add contact')}</Button>
          <LinkButton to="/app/customers/$id" params={{ id }} data-testid="cancel">{tr('Cancel')}</LinkButton>
        </FormActions>
      </Form>
    </>
  )
}
