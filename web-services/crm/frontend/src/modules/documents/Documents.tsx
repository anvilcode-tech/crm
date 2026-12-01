// Documents: plain-text documents, optionally linked to a quote. Routes: /app/documents, /new (?quote=), /$id, /$id/edit.
import { Link, useNavigate, useParams, useSearch, type LinkProps } from '@tanstack/react-router'
import { CircleCheck, FileText, Pencil, Receipt } from 'lucide-react'
import { useState } from 'react'
import { DOCUMENT_STATUSES, type CrmDocument, type Quote } from '../../../shared/schemas'
import { Badge, Button, Card, DataTable, DeleteButton, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Select, StatCard, StatGrid, Textarea, Dash, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'

const useId = () => (useParams({ strict: false }) as { id: string }).id

export function DocumentsList() {
  const q = useCrm<CrmDocument[]>('/documents')
  const columns: Column<CrmDocument>[] = [
    { key: 'title', label: tr('Title'), render: (r) => r.title, sort: (r) => r.title.toLowerCase() },
    { key: 'status', label: tr('Status'), render: (r) => <Badge tone={r.status === 'Final' ? 'success' : 'secondary'}>{tr(r.status)}</Badge>, sort: (r) => r.status, facet: (r) => tr(r.status) },
    { key: 'quote', label: tr('Quote'), render: (r) => (r.quote_id ? <span className="ui-labeled"><Receipt size={14} className="ui-icon" />{tr('Linked to a quote')}</span> : <Dash />) },
  ]
  const rows = q.data ?? []
  const finals = rows.filter((r) => r.status === 'Final').length
  return (
    <>
      <PageHeader title={tr('Documents')} description={tr('Plain-text documents, optionally linked to a quote.')}>
        <LinkButton to="/app/quotes">{tr('Quotes')}</LinkButton>
        <LinkButton variant="default" to="/app/documents/new" data-testid="new-document">{tr('New document')}</LinkButton>
      </PageHeader>
      {q.isPending && <Loading what="documents" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && rows.length === 0 && <EmptyState title={tr('No documents yet')} description={tr('Create the first document to get started.')} />}
      {q.data && rows.length > 0 && (
        <>
          <StatGrid>
            <StatCard label={tr('Documents')} value={rows.length} icon={<FileText size={18} />} />
            <StatCard label={tr('Drafts')} value={rows.length - finals} icon={<Pencil size={18} />} />
            <StatCard label={tr('Final')} value={finals} icon={<CircleCheck size={18} />} tone="success" />
          </StatGrid>
          <DataTable id="documents" label={tr('Documents')} columns={columns} rows={rows} rowId={(r) => r.id} href={(r) => ({ to: '/app/documents/$id', params: { id: r.id } })} searchText={(r) => `${r.title} ${r.status}`} placeholder={tr('Filter documents…')} entity="documents" />
        </>
      )}
    </>
  )
}

export function DocumentDetail() {
  const id = useId()
  const navigate = useNavigate()
  const doc = useCrm<CrmDocument>(`/documents/${id}`)
  const remove = useAct(() => crm('DELETE', `/documents/${id}`), { ok: 'Document deleted', quiet: true, done: () => void navigate({ to: '/app/documents' }) })
  if (doc.isPending) return <Loading what="document" />
  if (doc.error) return <LoadError error={doc.error} />
  const d = doc.data
  return (
    <>
      <PageHeader title={d.title} description={tr('Document details')}>
        <Badge tone={d.status === 'Final' ? 'success' : 'secondary'} data-testid="document-status-badge">{tr(d.status)}</Badge>
        {d.quote_id && <LinkButton to="/app/quotes/$id" params={{ id: d.quote_id }} data-testid="open-quote">{tr('Open quote')}</LinkButton>}
        <LinkButton to="/app/documents">{tr('Back')}</LinkButton>
        <LinkButton to="/app/documents/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this document?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card><pre className="ui-doc-content pre-wrap" data-testid="document-content">{d.content}</pre></Card>
      <FormError error={remove.error} />
    </>
  )
}

interface DocDraft {
  quote_id: string | null
  title: string
  content: string
  status: string
}

function DocumentForm({ initial, preselected, quotes, submitLabel, pending, error, cancel, onSave }: { initial?: CrmDocument; preselected?: string; quotes: Quote[]; submitLabel: string; pending: boolean; error: string | null; cancel: LinkProps; onSave: (d: DocDraft) => void }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [content, setContent] = useState(initial?.content ?? '')
  const [status, setStatus] = useState<string>(initial?.status ?? 'Draft')
  const [quoteId, setQuoteId] = useState(initial?.quote_id ?? preselected ?? '')
  const [submitted, setSubmitted] = useState(false)
  const titleError = submitted && !title.trim() ? tr('Title is required.') : null
  const contentError = submitted && !content.trim() ? tr('Content is required.') : null
  const submit = () => {
    setSubmitted(true)
    if (!title.trim() || !content.trim()) return
    onSave({ quote_id: quoteId || null, title, content, status })
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Title')} id="doc-title" error={titleError}>
          <Input id="doc-title" data-testid="doc-title" placeholder={tr('Cover letter')} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={tr('Content')} id="doc-content" description={tr('Plain text only; formatting and HTML are not interpreted.')} error={contentError}>
          <Textarea id="doc-content" data-testid="doc-content" rows={12} value={content} onChange={(e) => setContent(e.target.value)} />
        </Field>
        {initial ? (
          <Field label={tr('Status')} id="doc-status">
            <Select id="doc-status" data-testid="doc-status" value={status} onChange={(e) => setStatus(e.target.value)} options={DOCUMENT_STATUSES.map((s) => ({ value: s, label: tr(s) }))} />
          </Field>
        ) : (
          <Field label={tr('Linked quote')} id="doc-quote" description={tr('Optional. A document linked to a quote blocks deleting that quote.')}>
            <Select id="doc-quote" data-testid="doc-quote" value={quoteId} onChange={(e) => setQuoteId(e.target.value)} options={[{ value: '', label: tr('No linked quote') }, ...quotes.map((q) => ({ value: q.id, label: `${q.quote_number} · ${q.customer_name}` }))]} />
          </Field>
        )}
      </FieldGroup>
      <FormError error={error} />
      <FormActions>
        <Button type="submit" data-testid="submit" loading={pending}>{submitLabel}</Button>
        <Link {...cancel} className="ui-button ui-button-outline ui-button-md" data-testid="cancel">{tr('Cancel')}</Link>
      </FormActions>
    </Form>
  )
}

export function DocumentNew() {
  const navigate = useNavigate()
  const { quote } = useSearch({ from: '/app/_cabinet/documents/new' })
  const quotes = useCrm<Quote[]>('/documents/quotes')
  const create = useAct((d: DocDraft) => crm<CrmDocument>('POST', '/documents', { quote_id: d.quote_id, title: d.title, content: d.content }), {
    ok: 'Document created',
    quiet: true,
    done: (r) => void navigate({ to: '/app/documents/$id', params: { id: r.id } }),
  })
  return (
    <>
      <PageHeader title={tr('New document')} description={tr('Write a plain-text document.')} />
      {quotes.isPending && <Loading what="quotes" />}
      {quotes.data && (
        <DocumentForm preselected={quote} quotes={quotes.data} submitLabel={tr('Create document')} pending={create.pending} error={create.error} cancel={quote ? { to: '/app/quotes/$id', params: { id: quote } } : { to: '/app/documents' }} onSave={(d) => create.run(d)} />
      )}
    </>
  )
}

export function DocumentEdit() {
  const id = useId()
  const navigate = useNavigate()
  const doc = useCrm<CrmDocument>(`/documents/${id}`)
  const save = useAct((d: DocDraft) => crm<CrmDocument>('PATCH', `/documents/${id}`, { title: d.title, content: d.content, status: d.status }), {
    ok: 'Document updated',
    quiet: true,
    done: (r) => void navigate({ to: '/app/documents/$id', params: { id: r.id } }),
  })
  return (
    <>
      <PageHeader title={tr('Edit document')} description={tr('Update the title, text and status.')} />
      {doc.isPending && <Loading what="document" />}
      {doc.error && <LoadError error={doc.error} />}
      {doc.data && <DocumentForm initial={doc.data} quotes={[]} submitLabel={tr('Save changes')} pending={save.pending} error={save.error} cancel={{ to: '/app/documents/$id', params: { id } }} onSave={(d) => save.run(d)} />}
    </>
  )
}
