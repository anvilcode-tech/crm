// Contacts (legacy: pages/contacts, modules/contacts): a server-driven list (search, sort, company facet, paging in the address), the detail page and the form.
import { useNavigate } from '@tanstack/react-router'
import { Building2, Contact as ContactIcon, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { CONTACT_SORTS, type Contact, type ContactPage } from '../../../shared/schemas'
import { Button, Card, DataTable, DeleteButton, DetailList, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Person, orDash, StatCard, StatGrid, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'

/** The state of the list lives in the address, so a reload (or a copied link) shows the same page. */
export const contactsSearch = z.object({
  q: z.string().optional().catch(undefined),
  company: z.string().optional().catch(undefined),
  sort: z.enum(CONTACT_SORTS).optional().catch(undefined),
  order: z.enum(['asc', 'desc']).optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
  per_page: z.number().int().min(1).max(100).optional().catch(undefined),
})
export type ContactsSearch = z.infer<typeof contactsSearch>

const DEFAULT_PER_PAGE = 20
const COLUMN_SORTS = ['name', 'company', 'title'] as const

export function ContactsList({ search }: { search: ContactsSearch }) {
  const navigate = useNavigate({ from: '/app/contacts/' })
  const go = (patch: Partial<ContactsSearch>) => void navigate({ search: (s: ContactsSearch) => ({ ...s, ...patch }), replace: true })
  const perPage = search.per_page ?? DEFAULT_PER_PAGE
  const page = search.page ?? 1
  const sort = search.sort ?? 'name'
  const order = search.order ?? 'asc'
  const data = useCrm<ContactPage>('/contacts/search', { q: search.q?.trim() || undefined, company: search.company, sort, order, page, per_page: perPage }, { keepPrevious: true })

  // the search box: what is typed shows at once, the list asks the server 250 ms after the last key
  const [typed, setTyped] = useState(search.q ?? '')
  useEffect(() => {
    if (typed === (search.q ?? '')) return
    const t = setTimeout(() => go({ q: typed.trim() ? typed : undefined, page: undefined }), 250)
    return () => clearTimeout(t)
  }, [typed])
  // the server clamps a page that is out of range: the address follows
  useEffect(() => {
    if (data.data && data.data.page !== page) go({ page: data.data.page === 1 ? undefined : data.data.page })
  }, [data.data?.page])

  const d = data.data
  const columns: Column<Contact>[] = [
    { key: 'name', label: tr('Contact'), render: (c) => <Person name={c.name} sub={c.email} /> },
    { key: 'company', label: tr('Company'), render: (c) => (c.company.trim() ? <span className="ui-labeled"><Building2 size={14} className="ui-icon" />{c.company.trim()}</span> : orDash('')) },
    { key: 'title', label: tr('Job title'), render: (c) => orDash(c.title.trim()) },
  ]
  return (
    <>
      <PageHeader title={tr('Contacts')} description={tr('People in your directory.')}>
        <LinkButton to="/app/contacts/new" variant="default" data-testid="new-contact">{tr('New contact')}</LinkButton>
      </PageHeader>
      {data.error && <LoadError error={data.error} />}
      {data.isPending && <Loading what="contacts" />}
      {d && d.total_all === 0 && <EmptyState title={tr('No contacts yet')} description={tr('Create the first contact to get started.')} />}
      {d && d.total_all > 0 && (
        <div className="stack">
          <StatGrid>
            <StatCard testid="stat-contacts" label={tr('Contacts')} value={d.total_all} icon={<ContactIcon size={18} />} />
            <StatCard testid="stat-companies" label={tr('Companies')} value={d.company_count} icon={<Building2 size={18} />} tone="info" />
            <StatCard testid="stat-titled" label={tr('With a job title')} value={d.with_title} icon={<UserRound size={18} />} tone="success" hint={tr('{count} still missing one', { count: d.total_all - d.with_title })} />
          </StatGrid>
          <DataTable
            id="contacts"
            label={tr('Contacts')}
            columns={columns}
            rows={d.items}
            rowId={(c) => c.id}
            href={(c) => ({ to: '/app/contacts/$id', params: { id: c.id } })}
            placeholder={tr('Filter contacts…')}
            entity="contacts"
            server={{
              total: d.total,
              page: d.page - 1,
              pageSize: d.per_page,
              onPage: (p) => go({ page: p === 0 ? undefined : p + 1 }),
              onPageSize: (s) => go({ per_page: s === DEFAULT_PER_PAGE ? undefined : s, page: undefined }),
              query: typed,
              onQuery: setTyped,
              sort: { key: COLUMN_SORTS.includes(sort as (typeof COLUMN_SORTS)[number]) ? sort : 'name', desc: order === 'desc' },
              onSort: (key) => {
                const k = key as (typeof COLUMN_SORTS)[number]
                if (k === sort) go({ order: order === 'asc' ? 'desc' : undefined, page: undefined })
                else go({ sort: k === 'name' ? undefined : k, order: undefined, page: undefined })
              },
              facetColumn: 'company',
              facetOptions: d.companies,
              facet: search.company ?? null,
              onFacet: (v) => go({ company: v ?? undefined, page: undefined }),
              loading: data.isFetching,
            }}
          />
        </div>
      )}
    </>
  )
}

export function ContactDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const remove = useAct(() => crm('DELETE', `/contacts/${id}`), { ok: 'Contact deleted', done: () => void navigate({ to: '/app/contacts' }) })
  const contact = useCrm<Contact>(`/contacts/${id}`, undefined, { enabled: !remove.pending }) // not asked again while it is being deleted (it would answer 404)
  if (contact.isPending) return <Loading what="contact" />
  if (contact.error) return <LoadError error={contact.error} />
  const c = contact.data
  return (
    <>
      <PageHeader title={c.name} description={tr('Contact details')}>
        <LinkButton to="/app/contacts">{tr('Back')}</LinkButton>
        <LinkButton to="/app/contacts/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this contact?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card data-testid="contact-detail"><DetailList rows={[[tr('Name'), c.name], [tr('Email'), c.email], [tr('Company'), orDash(c.company)], [tr('Job title'), orDash(c.title)]]} /></Card>
    </>
  )
}

export function ContactForm({ initial, onSave, pending, error, submitLabel, cancelTo }: { initial?: Contact; onSave: (body: Record<string, string>) => void; pending: boolean; error: string | null; submitLabel: string; cancelTo: { to: '/app/contacts' } | { to: '/app/contacts/$id'; params: { id: string } } }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [email, setEmail] = useState(initial?.email ?? '')
  const [company, setCompany] = useState(initial?.company ?? '')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [submitted, setSubmitted] = useState(false)
  const nameError = submitted && !name.trim() ? tr('Name is required.') : null
  const emailError = submitted && !email.includes('@') ? tr('Enter a valid email address.') : null
  return (
    <Form onSubmit={() => (setSubmitted(true), name.trim() && email.includes('@') && onSave({ name, email, company, title }))}>
      <FieldGroup>
        <Field label={tr('Full name')} id="contact-name" error={nameError}><Input id="contact-name" data-testid="contact-name" autoComplete="name" placeholder={tr('Ada Lovelace')} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tr('Email')} id="contact-email" description={tr('Used for correspondence and quotes.')} error={emailError}><Input id="contact-email" data-testid="contact-email" type="email" autoComplete="email" placeholder={tr('ada@example.com')} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label={tr('Company')} id="contact-company"><Input id="contact-company" data-testid="contact-company" autoComplete="organization" placeholder={tr('Analytical Engines')} value={company} onChange={(e) => setCompany(e.target.value)} /></Field>
        <Field label={tr('Job title')} id="contact-title"><Input id="contact-title" data-testid="contact-title" autoComplete="organization-title" placeholder={tr('Chief Executive Officer')} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <LinkButton {...cancelTo} data-testid="cancel">{tr('Cancel')}</LinkButton>
      </FormActions>
    </Form>
  )
}

export function NewContact() {
  const navigate = useNavigate()
  const create = useAct((body: Record<string, string>) => crm<Contact>('POST', '/contacts', body), { ok: 'Contact created', quiet: true, done: (c) => void navigate({ to: '/app/contacts/$id', params: { id: c.id } }) })
  return (
    <>
      <PageHeader title={tr('New contact')} description={tr('Create a directory record.')} />
      <ContactForm onSave={create.run} pending={create.pending} error={create.error} submitLabel={tr('Create contact')} cancelTo={{ to: '/app/contacts' }} />
    </>
  )
}

export function EditContact({ id }: { id: string }) {
  const contact = useCrm<Contact>(`/contacts/${id}`)
  const navigate = useNavigate()
  const save = useAct((body: Record<string, string>) => crm<Contact>('PUT', `/contacts/${id}`, body), { ok: 'Contact updated', quiet: true, done: () => void navigate({ to: '/app/contacts/$id', params: { id } }) })
  return (
    <>
      <PageHeader title={tr('Edit contact')} description={tr('Update this directory record.')} />
      {contact.isPending ? <Loading what="contact" /> : contact.error ? <LoadError error={contact.error} /> : <ContactForm initial={contact.data} onSave={save.run} pending={save.pending} error={save.error} submitLabel={tr('Save changes')} cancelTo={{ to: '/app/contacts/$id', params: { id } }} />}
    </>
  )
}
