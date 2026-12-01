// The inbox of mentions: whoever is named after an @ in a comment gets a notification. The inbox is the handle of the signed-in person unless another one is asked for.
import { Link, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import type { Notification } from '../../../shared/schemas'
import { Badge, Button, EmptyState, FormError, Input, LinkButton, Loading, LoadError, PageHeader } from '../../components/ui/kit'
import { useMe } from '../../core/auth/me'
import { crm, useAct, useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { fmtStamp } from '../wiki/format'

export function Notifications() {
  const search = useSearch({ from: '/app/_cabinet/notifications/' })
  const me = useMe().data
  const [typed, setTyped] = useState<string | null>(null)
  const [applied, setApplied] = useState<string | null>(search.user_id?.trim() || null)
  const inbox = applied ?? me?.handle ?? ''
  const shown = typed ?? inbox
  const list = useCrm<Notification[]>('/team-hub/notifications', applied ? { user_id: applied } : undefined, { enabled: !!me })
  const mark = useAct((n: Notification) => crm<Notification>('PATCH', `/team-hub/notifications/${n.id}`, { user_id: inbox }), { ok: 'Marked as read', quiet: true })
  const rows = list.data ?? []
  return (
    <>
      <PageHeader title={tr('Notifications')} description={tr('Mentions and assignments for a user.')}>
        <LinkButton to="/app/wiki">{tr('Wiki')}</LinkButton>
        <LinkButton to="/app/comments">{tr('Comments')}</LinkButton>
      </PageHeader>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault()
          setApplied(shown.trim() || null)
          setTyped(null)
        }}
      >
        <label className="ui-label" htmlFor="notification-user">{tr('Inbox of')}</label>
        <Input id="notification-user" data-testid="notification-user" value={shown} onChange={(e) => setTyped(e.target.value)} />
        <Button type="submit" variant="outline" data-testid="notification-show">{tr('Show')}</Button>
      </form>
      {list.isPending && <Loading what="notifications" />}
      {list.error && <LoadError error={list.error} />}
      {list.data && rows.length === 0 && <EmptyState title={tr('Nothing here')} description={tr('Mentions notify the name after the @ in a comment, for example @alex. Try inbox "alex".')} />}
      {rows.length > 0 && (
        <div className="ui-data-table">
          <table className="ui-table" data-testid="notifications">
            <thead><tr><th>{tr('Message')}</th><th>{tr('From')}</th><th>{tr('When')}</th><th>{tr('Status')}</th><th /></tr></thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.id} data-testid="notification" data-read={n.read}>
                  <td>
                    <Link to="/app/comments" search={{ entity_type: n.entity_type, entity_id: n.entity_id }} className="ui-resource-link" data-testid="notification-message">{n.message}</Link>
                  </td>
                  <td>{n.actor_name}</td>
                  <td>{fmtStamp(n.created_at)}</td>
                  <td><Badge tone={n.read ? 'secondary' : 'info'} data-testid="notification-state">{n.read ? tr('Read') : tr('Unread')}</Badge></td>
                  <td>{!n.read && <Button variant="outline" size="sm" data-testid="mark-read" disabled={mark.pending} onClick={() => mark.run(n)}>{tr('Mark read')}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <FormError error={mark.error} />
    </>
  )
}
