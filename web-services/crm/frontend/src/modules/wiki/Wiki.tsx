// The team wiki: shared scripts, onboarding notes and guidelines. The author is the signed-in person (the server fills it in). Routes: /app/wiki, /new, /$id, /$id/edit.
import { Link, useNavigate, useParams, type LinkProps } from '@tanstack/react-router'
import { BookOpenText, Users } from 'lucide-react'
import { useState } from 'react'
import type { WikiArticle } from '../../../shared/schemas'
import { Button, Card, DataTable, DeleteButton, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Person, StatCard, StatGrid, Textarea, type Column } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { fmtStamp } from './format'

const useId = () => (useParams({ strict: false }) as { id: string }).id

export function WikiList() {
  const q = useCrm<WikiArticle[]>('/team-hub/wiki')
  const columns: Column<WikiArticle>[] = [
    { key: 'title', label: tr('Title'), render: (r) => r.title, sort: (r) => r.title.toLowerCase() },
    { key: 'summary', label: tr('Summary'), render: (r) => <span className="muted">{r.summary}</span> },
    { key: 'author', label: tr('Author'), render: (r) => <Person name={r.author_name} />, sort: (r) => r.author_name.toLowerCase(), facet: (r) => r.author_name },
    { key: 'updated', label: tr('Updated'), render: (r) => <span className="muted">{fmtStamp(r.updated_at)}</span>, sort: (r) => r.updated_at },
  ]
  const rows = q.data ?? []
  const authors = new Set(rows.map((r) => r.author_name)).size
  return (
    <>
      <PageHeader title={tr('Wiki')} description={tr('Shared scripts, onboarding notes and guidelines.')}>
        <LinkButton to="/app/notifications">{tr('Notifications')}</LinkButton>
        <LinkButton to="/app/comments">{tr('Comments')}</LinkButton>
        <LinkButton variant="default" to="/app/wiki/new" data-testid="new-article">{tr('New article')}</LinkButton>
      </PageHeader>
      {q.isPending && <Loading what="articles" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && rows.length === 0 && <EmptyState title={tr('No articles yet')} description={tr('Write the first article to get started.')} />}
      {q.data && rows.length > 0 && (
        <>
          <StatGrid>
            <StatCard label={tr('Articles')} value={rows.length} icon={<BookOpenText size={18} />} />
            <StatCard label={tr('Authors')} value={authors} icon={<Users size={18} />} tone="info" />
          </StatGrid>
          <DataTable id="wiki" label={tr('Wiki articles')} columns={columns} rows={rows} rowId={(r) => r.id} href={(r) => ({ to: '/app/wiki/$id', params: { id: r.id } })} searchText={(r) => `${r.title} ${r.summary} ${r.author_name}`} placeholder={tr('Filter articles…')} entity="articles" />
        </>
      )}
    </>
  )
}

export function ArticleDetail() {
  const id = useId()
  const navigate = useNavigate()
  const q = useCrm<WikiArticle>(`/team-hub/wiki/${id}`)
  const remove = useAct(() => crm('DELETE', `/team-hub/wiki/${id}`), { ok: 'Article deleted', quiet: true, done: () => void navigate({ to: '/app/wiki' }) })
  if (q.isPending) return <Loading what="article" />
  if (q.error) return <LoadError error={q.error} />
  const a = q.data
  return (
    <>
      <PageHeader title={a.title} description={`${a.summary} · ${a.author_name} · ${tr('Updated')} ${fmtStamp(a.updated_at)}`}>
        <LinkButton to="/app/wiki">{tr('Back')}</LinkButton>
        <LinkButton to="/app/wiki/$id/edit" params={{ id }} data-testid="edit">{tr('Edit')}</LinkButton>
        <DeleteButton confirm={tr('Delete this article?')} pending={remove.pending} onConfirm={() => remove.run(undefined)} />
      </PageHeader>
      <Card><pre className="ui-doc-content pre-wrap" data-testid="article-body">{a.body}</pre></Card>
      <FormError error={remove.error} />
    </>
  )
}

interface ArticleDraft {
  title: string
  summary: string
  body: string
}

function ArticleForm({ initial, submitLabel, pending, error, cancel, onSave }: { initial?: WikiArticle; submitLabel: string; pending: boolean; error: string | null; cancel: LinkProps; onSave: (d: ArticleDraft) => void }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [summary, setSummary] = useState(initial?.summary ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [submitted, setSubmitted] = useState(false)
  const titleError = submitted && !title.trim() ? tr('Title is required.') : null
  const summaryError = submitted && !summary.trim() ? tr('A one-line summary is required.') : null
  const bodyError = submitted && !body.trim() ? tr('Body is required.') : null
  const submit = () => {
    setSubmitted(true)
    if (!title.trim() || !summary.trim() || !body.trim()) return
    onSave({ title, summary, body })
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Title')} id="article-title" error={titleError}>
          <Input id="article-title" data-testid="article-title" placeholder={tr('Objection handling guide')} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={tr('Summary')} id="article-summary" description={tr('Shown in the article list.')} error={summaryError}>
          <Input id="article-summary" data-testid="article-summary" value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <Field label={tr('Body')} id="article-body" description={tr('Plain text only.')} error={bodyError}>
          <Textarea id="article-body" data-testid="article-body" rows={14} value={body} onChange={(e) => setBody(e.target.value)} />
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

export function ArticleNew() {
  const navigate = useNavigate()
  const create = useAct((d: ArticleDraft) => crm<WikiArticle>('POST', '/team-hub/wiki', d), { ok: 'Article created', quiet: true, done: (a) => void navigate({ to: '/app/wiki/$id', params: { id: a.id } }) })
  return (
    <>
      <PageHeader title={tr('New article')} description={tr('Publish something for the whole team.')} />
      <ArticleForm submitLabel={tr('Publish article')} pending={create.pending} error={create.error} cancel={{ to: '/app/wiki' }} onSave={(d) => create.run(d)} />
    </>
  )
}

export function ArticleEdit() {
  const id = useId()
  const navigate = useNavigate()
  const q = useCrm<WikiArticle>(`/team-hub/wiki/${id}`)
  const save = useAct((d: ArticleDraft) => crm<WikiArticle>('PATCH', `/team-hub/wiki/${id}`, d), { ok: 'Article updated', quiet: true, done: (a) => void navigate({ to: '/app/wiki/$id', params: { id: a.id } }) })
  return (
    <>
      <PageHeader title={tr('Edit article')} description={tr('Update the text; the last editor is recorded as the author.')} />
      {q.isPending && <Loading what="article" />}
      {q.error && <LoadError error={q.error} />}
      {q.data && <ArticleForm initial={q.data} submitLabel={tr('Save changes')} pending={save.pending} error={save.error} cancel={{ to: '/app/wiki/$id', params: { id } }} onSave={(d) => save.run(d)} />}
    </>
  )
}
