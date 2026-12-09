/**
 * @anvilcrm/notes: the UI half of the notes package, the smallest module with every part of the frontend contract, meant to be copied as the start of a new one:
 * its own section of the sidebar with two entries and two pages of the cabinet (`/app/notes`, `/app/notes/pinned`), a dashboard widget, a page of the admin of the installation (`/app/admin/notes`) and the Russian texts.
 * It imports nothing but `@anvilcrm/web-sdk`.
 */
import {
  api,
  Button,
  Card,
  defineModule,
  Empty,
  ErrorText,
  formatDate,
  Input,
  Link,
  Page,
  Table,
  tr,
  useAdminCan,
  useCan,
  useMutation,
  useQuery,
  useQueryClient,
  useShell,
} from '@anvilcrm/web-sdk'
import { type FormEvent, useState } from 'react'

import { ru } from './ru.ts'

interface Note {
  id: string
  body: string
  pinned: boolean
  source: 'manual' | 'event'
  author: string | null
  created_at: string
}

function useNotes() {
  const { workspace } = useShell()
  return useQuery({ queryKey: ['notes', workspace.id], queryFn: () => api<Note[]>('/notes') })
}

/** The cabinet pages: all notes (write, pin, delete; each action only for the roles that have its permission) and the pinned ones only. */
const AllNotes = () => <NotesPage pinnedOnly={false} />
const PinnedNotes = () => <NotesPage pinnedOnly />

function NotesPage({ pinnedOnly }: { pinnedOnly: boolean }) {
  const qc = useQueryClient()
  const notes = useNotes()
  const canWrite = useCan('notes.write')
  const canDelete = useCan('notes.delete')
  const [body, setBody] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['notes'] })
  const add = useMutation({ mutationFn: () => api('/notes', { body: { body } }), onSuccess: () => (setBody(''), refresh()) })
  const pin = useMutation({ mutationFn: (n: Note) => api(`/notes/${n.id}/pin`, { method: 'PUT', body: { pinned: !n.pinned } }), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (id: string) => api(`/notes/${id}`, { method: 'DELETE' }), onSuccess: refresh })
  const rows = (notes.data ?? []).filter((n) => !pinnedOnly || n.pinned)
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }
  return (
    <Page
      title={pinnedOnly ? tr('Pinned notes') : tr('Notes')}
      description={pinnedOnly ? tr('The notes the team pinned.') : tr('Short notes of the workspace. Adding a contact writes one by itself.')}
    >
      {canWrite && !pinnedOnly && (
        <form className="ac-note-form" onSubmit={onSubmit} data-testid="note-form">
          <Input value={body} onChange={(e) => setBody(e.target.value)} placeholder={tr('Write a note')} maxLength={2000} required data-testid="note-body" />
          <Button type="submit" disabled={add.isPending} data-testid="note-add">
            {tr('Add')}
          </Button>
        </form>
      )}
      <ErrorText error={add.error ?? pin.error ?? remove.error ?? notes.error} />
      {notes.isSuccess && rows.length === 0 ? (
        <Empty>{pinnedOnly ? tr('No pinned notes.') : tr('No notes yet.')}</Empty>
      ) : (
        <ul className="ac-notes" data-testid="notes">
          {rows.map((n) => (
            <li key={n.id} className="ui-card ac-note" data-pinned={n.pinned || undefined} data-source={n.source}>
              <p>{n.body}</p>
              <div className="ac-note-meta">
                <span className="ac-muted">
                  {n.source === 'event' ? tr('Automatic') : (n.author ?? '')} · {formatDate(n.created_at)}
                </span>
                <span className="ac-note-actions">
                  {canWrite && (
                    <Button variant="ghost" onClick={() => pin.mutate(n)} data-testid="note-pin">
                      {n.pinned ? tr('Unpin') : tr('Pin')}
                    </Button>
                  )}
                  {canDelete && (
                    <Button variant="ghost" onClick={() => remove.mutate(n.id)} data-testid="note-delete">
                      {tr('Delete')}
                    </Button>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Page>
  )
}

/** The dashboard widget: the three first notes (pinned first). */
function LatestNotes() {
  const notes = useNotes()
  const rows = (notes.data ?? []).slice(0, 3)
  return (
    <Card title={tr('Notes')} actions={<Link to="/app/notes">{tr('All')}</Link>}>
      <ErrorText error={notes.error} />
      {rows.length === 0 ? (
        <p className="ac-muted">{tr('No notes yet.')}</p>
      ) : (
        <ul className="ac-list">
          {rows.map((n) => (
            <li key={n.id}>
              <span>{n.body}</span>
              <span className="ac-muted">{formatDate(n.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

interface AdminNote {
  id: string
  workspace: string
  body: string
  source: string
  author: string | null
  created_at: string
}

/** The admin page: the latest notes of every workspace; deleting needs `notes.notes.remove` on top of `notes.notes.list`. */
function AdminNotes() {
  const qc = useQueryClient()
  const canRemove = useAdminCan('notes.notes.remove')
  const list = useQuery({ queryKey: ['admin', 'notes'], queryFn: () => api<{ total: number; items: AdminNote[] }>('/notes/admin/notes') })
  const remove = useMutation({ mutationFn: (id: string) => api(`/notes/admin/notes/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'notes'] }) })
  const items = list.data?.items ?? []
  return (
    <Page title={tr('All notes')} description={tr('The latest notes of every workspace of the installation.')}>
      <ErrorText error={list.error ?? remove.error} />
      {list.isSuccess && items.length === 0 ? (
        <Empty>{tr('No notes yet.')}</Empty>
      ) : (
        <Table
          rows={items}
          rowKey={(n) => n.id}
          columns={[
            { header: tr('Workspace'), cell: (n) => n.workspace },
            { header: tr('Note'), cell: (n) => <span className="ac-note-cell">{n.body}</span> },
            { header: tr('Author'), cell: (n) => (n.source === 'event' ? tr('Automatic') : (n.author ?? '—')) },
            { header: tr('Created'), cell: (n) => formatDate(n.created_at) },
            ...(canRemove
              ? [{ header: '', align: 'right' as const, cell: (n: AdminNote) => <Button variant="ghost" onClick={() => remove.mutate(n.id)} data-testid="admin-note-delete">{tr('Delete')}</Button> }]
              : []),
          ]}
        />
      )}
    </Page>
  )
}

export default defineModule({
  id: 'notes',
  label: 'Notes',
  // its own sidebar section "Notes" (the module's label) with two entries
  nav: [
    { to: '/app/notes', label: 'All notes', icon: 'documents', permission: 'notes.read' },
    { to: '/app/notes/pinned', label: 'Pinned', icon: 'tasks', permission: 'notes.read' },
  ],
  routes: [
    { path: 'notes', component: AllNotes },
    { path: 'notes/pinned', component: PinnedNotes },
  ],
  widgets: [{ id: 'latest', component: LatestNotes, permission: 'notes.read' }],
  admin: {
    icon: 'book-open',
    pages: [{ path: 'notes', title: 'All notes', component: AdminNotes, permission: 'notes.notes.list' }],
  },
  translations: { ru },
})
