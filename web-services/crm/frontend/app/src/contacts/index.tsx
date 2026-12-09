/** The UI of the people and companies of the core (id `contacts`, always in the build; it was the module @anvilcrm/contacts): people and companies (lists with search, a form, one person, one company with its people), a dashboard widget with the newest people. */
import {
  api,
  Button,
  buttonClass,
  Card,
  defineModule,
  Empty,
  ErrorText,
  Field,
  formatDate,
  formatNumber,
  Input,
  Link,
  Page,
  RecordActions,
  RecordView,
  Select,
  Stat,
  StatGrid,
  Table,
  tr,
  useCan,
  useMutation,
  useNavigate,
  useParams,
  useQuery,
  useQueryClient,
  useShell,
} from '@anvilcrm/web-sdk'
import { type FormEvent, type ReactNode, useState } from 'react'

import { ru } from './ru.ts'

export interface Contact {
  id: string
  name: string
  job_title: string
  email: string
  phone: string
  company_id: string | null
  company: string
  custom_fields: Record<string, unknown>
  created_at: string
  updated_at: string
}

export const KINDS = ['client', 'prospect', 'supplier', 'partner', 'other'] as const
export type Kind = (typeof KINDS)[number]
const KIND_LABEL: Record<Kind, string> = { client: 'Client', prospect: 'Prospect', supplier: 'Supplier', partner: 'Partner', other: 'Other' }

export interface Company {
  id: string
  name: string
  kind: Kind
  website: string
  email: string
  phone: string
  address: string
  note: string
  custom_fields: Record<string, unknown>
  people: number
  created_at: string
  updated_at: string
}

type Draft = Pick<Contact, 'name' | 'job_title' | 'email' | 'phone' | 'company'>
const EMPTY: Draft = { name: '', job_title: '', email: '', phone: '', company: '' }

type CompanyDraft = Pick<Company, 'name' | 'kind' | 'website' | 'email' | 'phone' | 'address' | 'note'>
const EMPTY_COMPANY: CompanyDraft = { name: '', kind: 'client', website: '', email: '', phone: '', address: '', note: '' }

function useContacts(params: Record<string, string> = {}) {
  const { workspace } = useShell()
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
  return useQuery({ queryKey: ['contacts', workspace.id, qs], queryFn: () => api<Contact[]>(`/contacts${qs ? `?${qs}` : ''}`) })
}

function useCompanies(params: Record<string, string> = {}) {
  const { workspace } = useShell()
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
  return useQuery({ queryKey: ['contacts', 'companies', workspace.id, qs], queryFn: () => api<Company[]>(`/contacts/companies${qs ? `?${qs}` : ''}`) })
}

/** People | Companies, on top of both lists. */
function Tabs({ active }: { active: 'people' | 'companies' }) {
  const tabs = [
    { id: 'people', to: '/app/contacts', label: tr('People') },
    { id: 'companies', to: '/app/contacts/companies', label: tr('Companies') },
  ]
  return (
    <div className="ui-tabs-list ac-tabs" role="tablist" data-testid="contacts-tabs">
      {tabs.map((t) => (
        <Link key={t.id} to={t.to} role="tab" aria-selected={active === t.id} className="ui-tabs-trigger" data-testid={`tab-${t.id}`}>
          {t.label}
        </Link>
      ))}
    </div>
  )
}

/** A link inside a clickable table row: opens its own page, not the row's. */
function CompanyLink({ id, name }: { id: string | null; name: string }) {
  if (!id) return null
  return (
    <Link to="/app/contacts/companies/$id" params={{ id }} onClick={(e) => e.stopPropagation()}>
      {name}
    </Link>
  )
}

function ContactForm({
  initial,
  submitLabel,
  onSubmit,
  busy,
  error,
  fixedCompany,
}: {
  initial: Draft
  submitLabel: string
  onSubmit: (d: Draft) => void
  busy: boolean
  error: unknown
  /** the form of a company page: the company is that one */
  fixedCompany?: boolean
}) {
  const [d, setD] = useState<Draft>(initial)
  const companies = useCompanies()
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSubmit(d)
  }
  return (
    <form className="ac-form" onSubmit={submit} data-testid="contact-form">
      <div className="ac-form ac-form-row">
        <Field label={tr('Name')}>
          <Input value={d.name} onChange={set('name')} required />
        </Field>
        <Field label={tr('Job title')}>
          <Input value={d.job_title} onChange={set('job_title')} />
        </Field>
        <Field label={tr('Email')}>
          <Input type="email" value={d.email} onChange={set('email')} />
        </Field>
        <Field label={tr('Phone')}>
          <Input value={d.phone} onChange={set('phone')} />
        </Field>
        {!fixedCompany && (
          <Field label={tr('Company')}>
            <Input value={d.company} onChange={set('company')} list="contacts-companies" placeholder={tr('A new name adds the company')} data-testid="contact-company" />
          </Field>
        )}
      </div>
      <datalist id="contacts-companies">
        {(companies.data ?? []).map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>
      <ErrorText error={error} />
      <div>
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}

function ContactsPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canWrite = useCan('contacts.write')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const list = useContacts({ q: q.trim() })
  const create = useMutation({
    mutationFn: (d: Draft) => api<Contact>('/contacts', { body: d }),
    onSuccess: () => {
      setAdding(false)
      void qc.invalidateQueries({ queryKey: ['contacts'] })
    },
  })
  return (
    <Page
      title={tr('Contacts')}
      actions={
        canWrite && (
          <Button onClick={() => setAdding(!adding)} variant={adding ? 'ghost' : 'primary'} data-testid="contact-add">
            {adding ? tr('Cancel') : tr('New person')}
          </Button>
        )
      }
    >
      <Tabs active="people" />
      {adding && (
        <Card title={tr('New person')}>
          <ContactForm initial={EMPTY} submitLabel={tr('Create')} onSubmit={(d) => create.mutate(d)} busy={create.isPending} error={create.error} />
        </Card>
      )}
      <Input placeholder={tr('Search by name, job title, email or company')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tr('Search')} />
      <ErrorText error={list.error} />
      {list.data && list.data.length === 0 ? (
        <Empty>{q ? tr('Nothing found.') : tr('No contacts yet.')}</Empty>
      ) : (
        <div className="ac-scroll">
          <Table
            rows={list.data ?? []}
            rowKey={(c) => c.id}
            onRowClick={(c) => void navigate({ to: '/app/contacts/$id', params: { id: c.id } })}
            columns={[
              { header: tr('Name'), cell: (c) => c.name },
              { header: tr('Job title'), cell: (c) => c.job_title },
              { header: tr('Company'), cell: (c) => <CompanyLink id={c.company_id} name={c.company} /> },
              { header: tr('Email'), cell: (c) => c.email },
              { header: tr('Phone'), cell: (c) => c.phone },
              { header: tr('Added'), cell: (c) => formatDate(c.created_at) },
            ]}
          />
        </div>
      )}
    </Page>
  )
}

function ContactPage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canWrite = useCan('contacts.write')
  const canDelete = useCan('contacts.delete')
  const one = useQuery({ queryKey: ['contacts', 'one', id], queryFn: () => api<Contact>(`/contacts/${id}`) })
  const save = useMutation({
    mutationFn: (d: Draft) => api<Contact>(`/contacts/${id}`, { method: 'PUT', body: d }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['contacts'] }),
  })
  const remove = useMutation({
    mutationFn: () => api(`/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['contacts'] })
      await navigate({ to: '/app/contacts' })
    },
  })
  const c = one.data
  return (
    <Page
      title={c?.name ?? tr('Contact')}
      description={c && (c.job_title || c.company) ? <ContactLine c={c} /> : undefined}
      actions={
        <>
          <Link to="/app/contacts" className={buttonClass('outline')}>
            {tr('All people')}
          </Link>
          {c && <RecordActions kind="contacts.person" id={c.id} />}
          {canDelete && c && (
            <Button variant="danger" onClick={() => window.confirm(tr('Delete this contact?')) && remove.mutate()} disabled={remove.isPending} data-testid="contact-delete">
              {tr('Delete')}
            </Button>
          )}
        </>
      }
    >
      <ErrorText error={one.error ?? remove.error} />
      {c && (
        <RecordView kind="contacts.person" id={c.id}>
          <Card title={canWrite ? tr('Edit') : undefined}>
            {canWrite ? (
              <ContactForm key={c.updated_at} initial={c} submitLabel={tr('Save')} onSubmit={(d) => save.mutate(d)} busy={save.isPending} error={save.error} />
            ) : (
              <p>{[c.email, c.phone].filter(Boolean).join(' · ')}</p>
            )}
            {save.isSuccess && <p className="ac-muted">{tr('Saved.')}</p>}
          </Card>
        </RecordView>
      )}
    </Page>
  )
}

/** "Owner, Corner Cafe" with the company as a link. */
function ContactLine({ c }: { c: Contact }) {
  return (
    <>
      {c.job_title}
      {c.job_title && c.company && ', '}
      <CompanyLink id={c.company_id} name={c.company} />
    </>
  )
}

function CompanyForm({ initial, submitLabel, onSubmit, busy, error }: { initial: CompanyDraft; submitLabel: string; onSubmit: (d: CompanyDraft) => void; busy: boolean; error: unknown }) {
  const [d, setD] = useState<CompanyDraft>(initial)
  const set = (k: keyof CompanyDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSubmit(d)
  }
  return (
    <form className="ac-form" onSubmit={submit} data-testid="company-form">
      <div className="ac-form ac-form-row">
        <Field label={tr('Name')}>
          <Input value={d.name} onChange={set('name')} required data-testid="company-name" />
        </Field>
        <Field label={tr('Kind')}>
          <Select value={d.kind} onChange={set('kind')} data-testid="company-kind">
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {tr(KIND_LABEL[k])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={tr('Website')}>
          <Input value={d.website} onChange={set('website')} />
        </Field>
        <Field label={tr('Email')}>
          <Input type="email" value={d.email} onChange={set('email')} />
        </Field>
        <Field label={tr('Phone')}>
          <Input value={d.phone} onChange={set('phone')} />
        </Field>
        <Field label={tr('Address')}>
          <Input value={d.address} onChange={set('address')} />
        </Field>
      </div>
      <Field label={tr('Note')}>
        <textarea className="ui-textarea-control" rows={3} value={d.note} onChange={set('note')} />
      </Field>
      <ErrorText error={error} />
      <div>
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}

function KindBadge({ kind }: { kind: Kind }) {
  return <span className={`ct-kind ct-kind-${kind}`}>{tr(KIND_LABEL[kind])}</span>
}

function CompaniesPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canWrite = useCan('contacts.write')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [adding, setAdding] = useState(false)
  const list = useCompanies({ q: q.trim(), kind })
  const create = useMutation({
    mutationFn: (d: CompanyDraft) => api<Company>('/contacts/companies', { body: d }),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['contacts'] })
      void navigate({ to: '/app/contacts/companies/$id', params: { id: c.id } })
    },
  })
  return (
    <Page
      title={tr('Contacts')}
      actions={
        canWrite && (
          <Button onClick={() => setAdding(!adding)} variant={adding ? 'ghost' : 'primary'} data-testid="company-add">
            {adding ? tr('Cancel') : tr('New company')}
          </Button>
        )
      }
    >
      <Tabs active="companies" />
      {adding && (
        <Card title={tr('New company')}>
          <CompanyForm initial={EMPTY_COMPANY} submitLabel={tr('Create')} onSubmit={(d) => create.mutate(d)} busy={create.isPending} error={create.error} />
        </Card>
      )}
      <div className="ct-filters">
        <Input placeholder={tr('Search by name, website, email or phone')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tr('Search')} />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={tr('Kind')} data-testid="companies-kind">
          <option value="">{tr('All kinds')}</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {tr(KIND_LABEL[k])}
            </option>
          ))}
        </Select>
      </div>
      <ErrorText error={list.error} />
      {list.data && list.data.length === 0 ? (
        <Empty>{q || kind ? tr('Nothing found.') : tr('No companies yet.')}</Empty>
      ) : (
        <div className="ac-scroll">
          <Table
            rows={list.data ?? []}
            rowKey={(c) => c.id}
            onRowClick={(c) => void navigate({ to: '/app/contacts/companies/$id', params: { id: c.id } })}
            columns={[
              { header: tr('Name'), cell: (c) => c.name },
              { header: tr('Kind'), cell: (c) => <KindBadge kind={c.kind} /> },
              { header: tr('People'), cell: (c) => formatNumber(c.people), align: 'right' },
              { header: tr('Website'), cell: (c) => c.website },
              { header: tr('Email'), cell: (c) => c.email },
              { header: tr('Phone'), cell: (c) => c.phone },
            ]}
          />
        </div>
      )}
    </Page>
  )
}

function CompanyPage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canWrite = useCan('contacts.write')
  const canDelete = useCan('contacts.delete')
  const [adding, setAdding] = useState(false)
  const one = useQuery({ queryKey: ['contacts', 'companies', 'one', id], queryFn: () => api<Company>(`/contacts/companies/${id}`) })
  const people = useContacts({ company_id: id })
  const save = useMutation({
    mutationFn: (d: CompanyDraft) => api<Company>(`/contacts/companies/${id}`, { method: 'PUT', body: d }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['contacts'] }),
  })
  const remove = useMutation({
    mutationFn: () => api(`/contacts/companies/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['contacts'] })
      await navigate({ to: '/app/contacts/companies' })
    },
  })
  const addPerson = useMutation({
    mutationFn: (d: Draft) => api<Contact>('/contacts', { body: { ...d, company: '', company_id: id } }),
    onSuccess: () => {
      setAdding(false)
      void qc.invalidateQueries({ queryKey: ['contacts'] })
    },
  })
  const c = one.data
  return (
    <Page
      title={c?.name ?? tr('Company')}
      description={c ? <KindBadge kind={c.kind} /> : undefined}
      actions={
        <>
          <Link to="/app/contacts/companies" className={buttonClass('outline')}>
            {tr('All companies')}
          </Link>
          {c && <RecordActions kind="contacts.company" id={c.id} />}
          {canDelete && c && (
            <Button
              variant="danger"
              onClick={() => window.confirm(tr('Delete this company? Its people stay, without a company.')) && remove.mutate()}
              disabled={remove.isPending}
              data-testid="company-delete"
            >
              {tr('Delete')}
            </Button>
          )}
        </>
      }
    >
      <ErrorText error={one.error ?? remove.error} />
      {c && (
        <RecordView kind="contacts.company" id={c.id}>
        <div className="ct-company">
          <Card
            title={tr('People')}
            actions={
              canWrite && (
                <Button variant={adding ? 'ghost' : 'outline'} onClick={() => setAdding(!adding)} data-testid="company-add-person">
                  {adding ? tr('Cancel') : tr('Add a person')}
                </Button>
              )
            }
          >
            {adding && (
              <ContactForm initial={EMPTY} fixedCompany submitLabel={tr('Add')} onSubmit={(d) => addPerson.mutate(d)} busy={addPerson.isPending} error={addPerson.error} />
            )}
            <ErrorText error={people.error} />
            {people.data && people.data.length === 0 ? (
              <p className="ac-muted">{tr('Nobody from this company yet.')}</p>
            ) : (
              <ul className="ct-people" data-testid="company-people">
                {(people.data ?? []).map((p) => (
                  <li key={p.id}>
                    <Link to="/app/contacts/$id" params={{ id: p.id }}>
                      {p.name}
                    </Link>
                    {p.job_title && <span>{p.job_title}</span>}
                    <span className="ac-muted">{[p.email, p.phone].filter(Boolean).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={canWrite ? tr('Edit') : tr('Details')}>
            {canWrite ? (
              <CompanyForm key={c.updated_at} initial={c} submitLabel={tr('Save')} onSubmit={(d) => save.mutate(d)} busy={save.isPending} error={save.error} />
            ) : (
              <CompanyDetails c={c} />
            )}
            {save.isSuccess && <p className="ac-muted">{tr('Saved.')}</p>}
          </Card>
        </div>
        </RecordView>
      )}
    </Page>
  )
}

function CompanyDetails({ c }: { c: Company }) {
  const rows: [string, ReactNode][] = [
    [tr('Website'), c.website],
    [tr('Email'), c.email],
    [tr('Phone'), c.phone],
    [tr('Address'), c.address],
    [tr('Note'), c.note],
  ]
  return (
    <dl className="ct-details">
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
    </dl>
  )
}

interface WorkspaceCount {
  workspace_id: string
  workspace: string
  contacts: number
  last_added: string | null
}

/** The admin page of the module (/app/admin/contacts): every workspace of the installation with its number of contacts. Needs `contacts.workspaces.list`. */
function ContactsByWorkspace() {
  const list = useQuery({ queryKey: ['admin', 'contacts', 'workspaces'], queryFn: () => api<{ total: number; items: WorkspaceCount[] }>('/contacts/admin/workspaces') })
  const items = list.data?.items ?? []
  const total = items.reduce((n, w) => n + w.contacts, 0)
  return (
    <Page title={tr('Contacts by workspace')} description={tr('How many contacts every workspace of the installation keeps.')}>
      <ErrorText error={list.error} />
      <StatGrid>
        <Stat label={tr('Workspaces')} value={formatNumber(items.length)} />
        <Stat label={tr('Contacts')} value={formatNumber(total)} />
      </StatGrid>
      {list.isSuccess && items.length === 0 ? (
        <Empty>{tr('No workspaces yet.')}</Empty>
      ) : (
        <Table
          rows={items}
          rowKey={(w) => w.workspace_id}
          columns={[
            { header: tr('Workspace'), cell: (w) => w.workspace },
            { header: tr('Contacts'), cell: (w) => formatNumber(w.contacts), align: 'right' },
            { header: tr('Last added'), cell: (w) => (w.last_added ? formatDate(w.last_added) : '—'), align: 'right' },
          ]}
        />
      )}
    </Page>
  )
}

function NewestContacts() {
  const list = useContacts()
  const rows = (list.data ?? []).slice(0, 5)
  return (
    <Card title={tr('Newest contacts')} actions={<Link to="/app/contacts">{tr('All')}</Link>}>
      <ErrorText error={list.error} />
      {rows.length === 0 ? (
        <p className="ac-muted">{tr('No contacts yet.')}</p>
      ) : (
        <ul className="ac-list">
          {rows.map((c) => (
            <li key={c.id}>
              <Link to="/app/contacts/$id" params={{ id: c.id }}>
                {c.name}
              </Link>{' '}
              <span className="ac-muted">{c.company}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export default defineModule({
  id: 'contacts',
  label: 'Contacts',
  nav: [
    { to: '/app/contacts', label: 'People', icon: 'contacts', permission: 'contacts.read' },
    { to: '/app/contacts/companies', label: 'Companies', icon: 'companies', permission: 'contacts.read' },
  ],
  routes: [
    { path: 'contacts', component: ContactsPage },
    { path: 'contacts/companies', component: CompaniesPage },
    { path: 'contacts/companies/$id', component: CompanyPage },
    { path: 'contacts/$id', component: ContactPage },
  ],
  widgets: [{ id: 'newest', component: NewestContacts, permission: 'contacts.read' }],
  // the admin of the installation: the backend declares `contacts.workspaces.list` in `admin_permissions` and checks it in `/api/contacts/admin/workspaces`
  admin: {
    group: 'Contacts',
    icon: 'users',
    pages: [{ path: 'contacts', title: 'Contacts by workspace', component: ContactsByWorkspace, permission: 'contacts.workspaces.list' }],
  },
  translations: { ru },
})
