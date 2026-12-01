// Accounts (legacy: pages/accounts, modules/accounts): companies, each with the people who work there (account contacts).
import { useNavigate } from '@tanstack/react-router'
import { Building2, Eye, Store } from 'lucide-react'
import { useState } from 'react'
import type { Account, AccountContact } from '../../../shared/schemas'
import { Button, Card, CardHeader, DataTable, DeleteButton, DetailList, Dash, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Person, orDash, StatCard, StatGrid, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'

const columns = (): Column<Account>[] => [
  { key: 'name', label: tr('Account'), sort: (a) => a.name.toLowerCase(), render: (a) => <Person name={a.name} sub={a.website.trim()} /> },
  { key: 'industry', label: tr('Industry'), sort: (a) => a.industry.toLowerCase(), facet: (a) => a.industry.trim(), render: (a) => orDash(a.industry.trim()) },
  { key: 'phone', label: tr('Phone'), render: (a) => (a.phone.trim() ? <span style={{ fontFamily: 'var(--font-mono)' }}>{a.phone.trim()}</span> : <Dash />) },
]

export function AccountsList() {
  const accounts = useCrm<Account[]>('/accounts')
  const rows = accounts.data ?? []
  const industries = new Set(rows.map((a) => a.industry.trim()).filter(Boolean)).size
  const withWebsite = rows.filter((a) => a.website.trim()).length
  return (
    <>
      <PageHeader title={tr('Accounts')} description={tr('Companies you work with.')}>
        <LinkButton to="/app/accounts/new" variant="default" data-testid="new-account">{tr('New account')}</LinkButton>
      </PageHeader>
      {accounts.isPending ? (
        <Loading what="accounts" />
      ) : accounts.error ? (
        <LoadError error={accounts.error} />
      ) : rows.length === 0 ? (
        <EmptyState title={tr('No accounts yet')} description={tr('Create the first account to get started.')} />
      ) : (
        <div className="stack">
          <StatGrid>
            <StatCard testid="stat-accounts" label={tr('Accounts')} value={rows.length} icon={<Building2 size={18} />} />
            <StatCard testid="stat-industries" label={tr('Industries')} value={industries} icon={<Store size={18} />} tone="info" />
            <StatCard testid="stat-website" label={tr('With a website')} value={withWebsite} icon={<Eye size={18} />} tone="success" />
          </StatGrid>
          <DataTable id="accounts" label={tr('Accounts')} columns={columns()} rows={rows} rowId={(a) => a.id} href={(a) => ({ to: '/app/accounts/$id', params: { id: a.id } })} searchText={(a) => `${a.name} ${a.industry} ${a.website} ${a.phone}`} placeholder={tr('Filter accounts…')} entity="accounts" />
        </div>
      )}
    </>
  )
}

export function AccountDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const remove = useAct(() => crm('DELETE', `/accounts/${id}`), { ok: 'Account deleted', done: () => void navigate({ to: '/app/accounts' }) })
  const account = useCrm<Account>(`/accounts/${id}`, undefined, { enabled: !remove.pending }) // not asked again while it is being deleted (it would answer 404)
  const people = useCrm<AccountContact[]>(`/accounts/${id}/contacts`, undefined, { enabled: !remove.pending })
  const removePerson = useAct((cid: string) => crm('DELETE', `/accounts/${id}/contacts/${cid}`), { ok: 'Contact removed' })
  const [asking, setAsking] = useState<string | null>(null)
  if (account.isPending) return <Loading what="account" />
  if (account.error) return <LoadError error={account.error} />
  const a = account.data
  return (
    <>
      <PageHeader title={a.name} description={tr('Account details')}>
        <LinkButton to="/app/accounts">{tr('Back')}</LinkButton>
        <LinkButton to="/app/accounts/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this account and its contacts?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card data-testid="account-detail"><DetailList rows={[[tr('Name'), a.name], [tr('Industry'), orDash(a.industry)], [tr('Website'), orDash(a.website)], [tr('Phone'), orDash(a.phone)]]} /></Card>
      <PageHeader title={tr('Contacts')} description={tr('People at this account.')}>
        <LinkButton to="/app/accounts/$id/contacts/new" params={{ id }} variant="default" data-testid="add-contact">{tr('Add contact')}</LinkButton>
      </PageHeader>
      {people.isPending ? (
        <Loading what="contacts" />
      ) : people.error ? (
        <LoadError error={people.error} />
      ) : people.data.length === 0 ? (
        <EmptyState title={tr('No contacts yet')} />
      ) : (
        <Card>
          <table className="ui-table" aria-label={tr('Contacts')} data-testid="account-contacts">
            <thead className="ui-table-header">
              <tr><th className="ui-table-head">{tr('Name')}</th><th className="ui-table-head">{tr('Email')}</th><th className="ui-table-head">{tr('Title')}</th><th className="ui-table-head">{tr('Phone')}</th><th className="ui-table-head" /></tr>
            </thead>
            <tbody className="ui-table-body">
              {people.data.map((p) => (
                <tr key={p.id} className="ui-table-row" data-testid="account-contact" data-id={p.id}>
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

export function AccountForm({ initial, onSave, pending, error, submitLabel, cancelTo }: { initial?: Account; onSave: (body: Record<string, string>) => void; pending: boolean; error: string | null; submitLabel: string; cancelTo: { to: '/app/accounts' } | { to: '/app/accounts/$id'; params: { id: string } } }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [industry, setIndustry] = useState(initial?.industry ?? '')
  const [website, setWebsite] = useState(initial?.website ?? '')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [submitted, setSubmitted] = useState(false)
  const nameError = submitted && !name.trim() ? tr('Account name is required.') : null
  return (
    <Form onSubmit={() => (setSubmitted(true), name.trim() && onSave({ name, industry, website, phone }))}>
      <FieldGroup>
        <Field label={tr('Account name')} id="account-name" error={nameError}><Input id="account-name" data-testid="account-name" placeholder={tr('Analytical Engines')} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tr('Industry')} id="account-industry"><Input id="account-industry" data-testid="account-industry" placeholder={tr('Technology')} value={industry} onChange={(e) => setIndustry(e.target.value)} /></Field>
        <Field label={tr('Website')} id="account-website"><Input id="account-website" data-testid="account-website" type="url" placeholder={tr('https://example.com')} value={website} onChange={(e) => setWebsite(e.target.value)} /></Field>
        <Field label={tr('Phone')} id="account-phone"><Input id="account-phone" data-testid="account-phone" type="tel" placeholder={tr('+1 555 0100')} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <LinkButton {...cancelTo} data-testid="cancel">{tr('Cancel')}</LinkButton>
      </FormActions>
    </Form>
  )
}

export function NewAccount() {
  const navigate = useNavigate()
  const create = useAct((body: Record<string, string>) => crm<Account>('POST', '/accounts', body), { ok: 'Account created', quiet: true, done: (a) => void navigate({ to: '/app/accounts/$id', params: { id: a.id } }) })
  return (
    <>
      <PageHeader title={tr('New account')} description={tr('Create a company record.')} />
      <AccountForm onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Create account')} cancelTo={{ to: '/app/accounts' }} />
    </>
  )
}

export function EditAccount({ id }: { id: string }) {
  const account = useCrm<Account>(`/accounts/${id}`)
  const navigate = useNavigate()
  const save = useAct((body: Record<string, string>) => crm<Account>('PUT', `/accounts/${id}`, body), { ok: 'Account updated', quiet: true, done: () => void navigate({ to: '/app/accounts/$id', params: { id } }) })
  return (
    <>
      <PageHeader title={tr('Edit account')} description={tr('Update this company record.')} />
      {account.isPending ? <Loading what="account" /> : account.error ? <LoadError error={account.error} /> : <AccountForm initial={account.data} onSave={save.run} pending={save.pending} error={save.error} submitLabel={tr('Save changes')} cancelTo={{ to: '/app/accounts/$id', params: { id } }} />}
    </>
  )
}

/** /accounts/$id/contacts/new: adds a person to the account. */
export function NewAccountContact({ id }: { id: string }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [title, setTitle] = useState('')
  const [phone, setPhone] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const create = useAct((body: Record<string, string>) => crm<AccountContact>('POST', `/accounts/${id}/contacts`, body), { ok: 'Contact added', quiet: true, done: () => void navigate({ to: '/app/accounts/$id', params: { id } }) })
  const nameError = submitted && !name.trim() ? tr('Name is required.') : null
  const emailError = submitted && !email.includes('@') ? tr('Enter a valid email address.') : null
  return (
    <>
      <PageHeader title={tr('Add account contact')} description={tr('Add a person to this account.')} />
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
          <LinkButton to="/app/accounts/$id" params={{ id }} data-testid="cancel">{tr('Cancel')}</LinkButton>
        </FormActions>
      </Form>
    </>
  )
}
