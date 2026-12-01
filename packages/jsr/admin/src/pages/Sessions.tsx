// /app/admin/sessions (packages/admin_ui/src/pages/sessions.rs): where users are signed in right now; the current session is marked with a green blinking dot at the start of its first cell (absolutely placed, so the e-mail does not move) and ending it signs you out.
import { useState } from 'react'
import { tr } from '../host.ts'
import { overridable } from '../extend.tsx'
import { adminApi, fmtDt, matches, useAdminList, useAdminMe, usePermissions, type SessionView } from '../api.ts'
import { AdminPage } from '../layout.tsx'
import { useConfirm } from '../ui/overlays.tsx'
import { Badge, Button, PageHeader } from '../ui/primitives.tsx'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx'
import { useToast } from '../ui/toast.tsx'
import { ErrorBanner, TableCard, useAct } from './shared.tsx'

function AdminSessionsCore() {
  return <AdminPage title={tr('Sessions')} permission="auth.sessions.list"><SessionsContent /></AdminPage>
}

function SessionsContent() {
  const toast = useToast()
  const confirm = useConfirm()
  const perms = usePermissions()
  const sessions = useAdminList<SessionView>('sessions', '/sessions', 'screen.adminSessions')
  const current = useAdminMe().data?.session_id ?? ''
  const { error, act } = useAct()
  const [query, setQuery] = useState('')
  const visible = sessions.items.filter((s) => matches(query, [s.user_email, s.device, s.ip]))

  const revoke = async (s: SessionView) => {
    const isCurrent = s.id === current
    const ok = await confirm({
      title: tr('End the session?'),
      description: isCurrent ? tr('This is your current session — you will be signed out. End it?') : tr('End the session of {email} ({device})?', { email: s.user_email, device: s.device }),
      action: tr('End'),
      destructive: true,
    })
    if (ok) await act(() => adminApi('DELETE', `/sessions/${s.id}`, 'screen.adminSessions'), () => toast.success(tr('Session ended')))
  }

  return (
    <div data-spec="screen.adminSessions">
      <PageHeader title={tr('Sessions')} description={tr('Where users are signed in right now.')}>
        <Button variant="outline" iconLeft="refresh-cw" loading={sessions.loading} data-testid="adm-refresh" onClick={sessions.reload}>{tr('Refresh')}</Button>
      </PageHeader>
      <ErrorBanner error={sessions.error} />
      <ErrorBanner error={error} />
      <TableCard title={tr('Active sessions')} empty={!visible.length && !sessions.loading} emptyText={tr('No active sessions.')} query={query} onQuery={setQuery} placeholder={tr('Search sessions…')} data-testid="adm-table">
        <TableHeader>
          <TableRow><TableHead>{tr('User')}</TableHead><TableHead>{tr('Device')}</TableHead><TableHead>{tr('IP')}</TableHead><TableHead>{tr('Started')}</TableHead><TableHead>{tr('Last active')}</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((s) => (
            <TableRow key={s.id} data-testid="adm-row" data-email={s.user_email} data-current={s.id === current}>
              <TableCell className="adm-session-cell">{s.id === current && <span className="adm-session-dot" role="img" aria-label={tr('current')} title={tr('current')} data-testid="adm-current" />}{s.user_email}</TableCell>
              <TableCell>{s.device}</TableCell>
              <TableCell><span className="adm-mono">{s.ip || '—'}</span></TableCell>
              <TableCell>{fmtDt(s.started_at)}</TableCell>
              <TableCell>{fmtDt(s.last_active)}</TableCell>
              <TableCell><div className="adm-row-actions">{perms.can('auth.sessions.remove') && <Button variant="outline" size="sm" data-testid="adm-end" onClick={() => void revoke(s)}>{tr('End')}</Button>}</div></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </TableCard>
    </div>
  )
}

/** The page of the route; an extension may wrap or replace it (`defineAdminExtension({ pages: { sessions } })`). */
export const AdminSessions = overridable('sessions', AdminSessionsCore)
