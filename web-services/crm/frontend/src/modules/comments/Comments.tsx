// Comments on a record (a workspace, a project, a task, a contact or a deal): the list for a record and the form of a new comment. @name in the text notifies that person.
// The author is the signed-in person (the server fills it in). Routes: /app/comments (?entity_type=&entity_id=), /app/comments/new.
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { COMMENT_ENTITY_TYPES, type Comment } from '../../../shared/schemas'
import { Badge, Button, Card, EmptyState, Field, FieldGroup, Form, FormActions, FormError, Input, LinkButton, Loading, LoadError, PageHeader, Select, Textarea } from '../../components/ui/kit'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { fmtStamp } from '../wiki/format'

export const DEFAULT_ENTITY_TYPE = 'project'
export const DEFAULT_ENTITY_ID = 'labcrm-launch'

const typeOptions = (current: string) => {
  const all: string[] = [...COMMENT_ENTITY_TYPES]
  return (all.includes(current) ? all : [current, ...all]).map((t) => ({ value: t, label: tr(t) }))
}

export function CommentsList() {
  const search = useSearch({ from: '/app/_cabinet/comments/' })
  const [type, setType] = useState(search.entity_type?.trim() || DEFAULT_ENTITY_TYPE)
  const [id, setId] = useState(search.entity_id?.trim() || DEFAULT_ENTITY_ID)
  const [applied, setApplied] = useState({ entity_type: tr(type), entity_id: id })
  const list = useCrm<Comment[]>('/team-hub/comments', applied)
  return (
    <>
      <PageHeader title={tr('Comments')} description={tr('Discussion on a record. Use @name to notify someone.')}>
        <LinkButton to="/app/wiki">{tr('Wiki')}</LinkButton>
        <LinkButton to="/app/notifications">{tr('Notifications')}</LinkButton>
        <LinkButton variant="default" to="/app/comments/new" search={applied} data-testid="new-comment">{tr('New comment')}</LinkButton>
      </PageHeader>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault()
          setApplied({ entity_type: type.trim(), entity_id: id.trim() })
        }}
      >
        <label className="ui-label" htmlFor="comment-entity-type">{tr('Record type')}</label>
        <Select id="comment-entity-type" data-testid="comment-entity-type" style={{ maxWidth: 180 }} value={type} options={typeOptions(type)} onChange={(e) => setType(e.target.value)} />
        <label className="ui-label" htmlFor="comment-entity-id">{tr('Record id')}</label>
        <Input id="comment-entity-id" data-testid="comment-entity-id" value={id} onChange={(e) => setId(e.target.value)} />
        <Button type="submit" variant="outline" data-testid="comment-show">{tr('Show')}</Button>
      </form>
      {list.isPending && <Loading what="comments" />}
      {list.error && <LoadError error={list.error} />}
      {list.data && list.data.length === 0 && <EmptyState title={tr('No comments yet')} description={tr('Start the discussion with a new comment.')} />}
      <div className="stack" data-testid="comments">
        {list.data?.map((c) => (
          <Card key={c.id} data-testid="comment">
            <div className="ui-card-content">
              <p className="muted">{`${c.author_name} · ${fmtStamp(c.created_at)}`}</p>
              <pre className="ui-doc-content pre-wrap" data-testid="comment-body">{c.body}</pre>
              <div className="ui-page-actions">
                {c.mentions.map((m) => <Badge key={m} data-testid="mention">{`@${m}`}</Badge>)}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </>
  )
}

export function CommentNew() {
  const search = useSearch({ from: '/app/_cabinet/comments/new' })
  const navigate = useNavigate()
  const [type, setType] = useState(search.entity_type?.trim() || DEFAULT_ENTITY_TYPE)
  const [id, setId] = useState(search.entity_id?.trim() || DEFAULT_ENTITY_ID)
  const [body, setBody] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const back = { to: '/app/comments' as const, search: { entity_type: type.trim(), entity_id: id.trim() } }
  const create = useAct((d: { entity_type: string; entity_id: string; body: string }) => crm<Comment>('POST', '/team-hub/comments', d), {
    ok: 'Comment posted',
    quiet: true,
    done: (_, d) => void navigate({ to: '/app/comments', search: { entity_type: d.entity_type, entity_id: d.entity_id } }),
  })
  const bodyError = submitted && !body.trim() ? tr('Write a comment first.') : null
  const submit = () => {
    setSubmitted(true)
    if (!body.trim()) return
    create.run({ entity_type: type.trim(), entity_id: id.trim(), body })
  }
  return (
    <>
      <PageHeader title={tr('New comment')} description={tr('On {entity_type} “{entity_id}”.', { entity_type: tr(type), entity_id: id })} />
      <Form onSubmit={submit}>
        <FieldGroup>
          <Field label={tr('Record type')} id="comment-entity-type">
            <Select id="comment-entity-type" data-testid="comment-entity-type" value={type} options={typeOptions(type)} onChange={(e) => setType(e.target.value)} />
          </Field>
          <Field label={tr('Record id')} id="comment-entity-id">
            <Input id="comment-entity-id" data-testid="comment-entity-id" value={id} onChange={(e) => setId(e.target.value)} />
          </Field>
          <Field label={tr('Comment')} id="comment-body" description={tr('Mention teammates with @name; they get a notification.')} error={bodyError}>
            <Textarea id="comment-body" data-testid="comment-body" rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
        </FieldGroup>
        <FormError error={create.error} />
        <FormActions>
          <Button type="submit" data-testid="submit" loading={create.pending}>{tr('Post comment')}</Button>
          <Link {...back} className="ui-button ui-button-outline ui-button-md" data-testid="cancel">{tr('Cancel')}</Link>
        </FormActions>
      </Form>
    </>
  )
}
