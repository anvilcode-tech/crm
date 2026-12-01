// The form of a task (create and edit; the status field only when editing, a new task starts as "To do").
import { useState } from 'react'
import { Link, type LinkProps } from '@tanstack/react-router'
import type { Task } from '../../../shared/schemas'
import { tr } from '../../core/i18n'
import { Button, Field, FieldGroup, Form, FormActions, FormError, Input, Select, Textarea } from '../../components/ui/kit'
import { PRIORITIES, STATUSES, nonEmpty } from './common'

const DEFAULT_PRIORITY = 'medium'
const DEFAULT_STATUS = 'todo'

export interface TaskValues {
  title: string
  description: string | null
  due_date: string | null
  priority: string
  assignee: string | null
  status: string
}

export function TaskForm({ initial, submitLabel, onSave, pending, error, cancel }: { initial?: Task; submitLabel: string; onSave: (v: TaskValues) => void; pending: boolean; error: string | null; cancel: LinkProps }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [due, setDue] = useState(initial?.due_date ?? '')
  const [priority, setPriority] = useState<string>(initial?.priority ?? DEFAULT_PRIORITY)
  const [assignee, setAssignee] = useState(initial?.assignee ?? '')
  const [status, setStatus] = useState<string>(initial?.status ?? DEFAULT_STATUS)
  const [submitted, setSubmitted] = useState(false)
  const titleError = submitted && !title.trim() ? tr('Title is required.') : null
  const submit = () => {
    setSubmitted(true)
    if (!title.trim()) return
    onSave({ title, description: nonEmpty(description), due_date: nonEmpty(due), priority, assignee: nonEmpty(assignee), status })
  }
  return (
    <Form onSubmit={submit}>
      <FieldGroup>
        <Field label={tr('Title')} id="task-title" error={titleError}>
          <Input id="task-title" data-testid="task-title" placeholder={tr('Call Ada about the quote')} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={tr('Description')} id="task-description">
          <Textarea id="task-description" data-testid="task-description" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label={tr('Priority')} id="task-priority">
          <Select id="task-priority" data-testid="task-priority" value={priority} onChange={(e) => setPriority(e.target.value)} options={PRIORITIES.map(([value, label]) => ({ value, label: tr(label) }))} />
        </Field>
        <Field label={tr('Assignee')} id="task-assignee">
          <Input id="task-assignee" data-testid="task-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} />
        </Field>
        <Field label={tr('Due date')} id="task-due">
          <Input id="task-due" data-testid="task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        {initial && (
          <Field label={tr('Status')} id="task-status">
            <Select id="task-status" data-testid="task-status" value={status} onChange={(e) => setStatus(e.target.value)} options={STATUSES.map(([value, label]) => ({ value, label: tr(label) }))} />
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
