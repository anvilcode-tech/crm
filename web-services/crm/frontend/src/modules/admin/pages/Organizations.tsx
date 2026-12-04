// /app/admin/organizations: the support view of the SaaS. Every client organization with its owner, workspaces and people; one organization shows its workspaces with
// the members, the open invitations and the record counts of each (GET /api/crm/admin/organizations[/{id}], the admin role). Read only: support looks, the client acts.
import { AdminPage } from '@lab/admin/layout'
import { tr } from '@lab/admin/host'
import { Badge, Button, Card, CardHeader, CardTitle, PageHeader, StatCard, StatGrid } from '@lab/admin/ui/primitives'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@lab/admin/ui/table'
import { useQuery } from '@tanstack/react-query'
import type { AdminOrganization as Org, AdminOrganizationDetail } from '../../../../shared/schemas'
import { crm, errorText } from '../../../core/crm'
import { fmtDate } from '../../../core/i18n'

const roleText = (r: string) => tr(r.charAt(0).toUpperCase() + r.slice(1))

export function AdminOrganizations() {
  return (
    <AdminPage title={tr('Organizations')}>
      <List />
    </AdminPage>
  )
}

function List() {
  const orgs = useQuery({ queryKey: ['admin', 'crm-orgs'], queryFn: () => crm<Org[]>('GET', '/admin/organizations') })
  const d = orgs.data
  return (
    <div data-testid="adm-organizations">
      <PageHeader title={tr('Organizations')} description={tr('Every client of AnvilCode CRM, their workspaces and people.')}>
        <Button variant="outline" onClick={() => void orgs.refetch()}>{tr('Refresh')}</Button>
      </PageHeader>
      {orgs.isPending && <p className="adm-muted">{tr('Loading…')}</p>}
      {orgs.error && <p role="alert" className="ui-field-error">{tr(errorText(orgs.error))}</p>}
      {d && (
        <>
          <StatGrid>
            <StatCard label={tr('Organizations')} value={d.length} icon="flag" />
            <StatCard label={tr('Workspaces')} value={d.reduce((s, o) => s + o.workspaces, 0)} icon="activity" tone="info" />
            <StatCard label={tr('Memberships')} value={d.reduce((s, o) => s + o.members, 0)} icon="circle-check" tone="success" />
          </StatGrid>
          <Card className="adm-table-card">
            <CardHeader><CardTitle>{tr('Organizations')}</CardTitle></CardHeader>
            <Table>
              <TableHeader>
                <TableRow><TableHead>{tr('Organization')}</TableHead><TableHead>{tr('Owner')}</TableHead><TableHead>{tr('Workspaces')}</TableHead><TableHead>{tr('Memberships')}</TableHead><TableHead>{tr('Created')}</TableHead><TableHead /></TableRow>
              </TableHeader>
              <TableBody>
                {d.map((o) => (
                  <TableRow key={o.id} data-testid="org-row">
                    <TableCell>{o.name}</TableCell>
                    <TableCell>{o.owner ? `${o.owner.name} · ${o.owner.email}` : '—'}</TableCell>
                    <TableCell>{o.workspaces}</TableCell>
                    <TableCell>{o.members}</TableCell>
                    <TableCell>{fmtDate(o.created_at.slice(0, 10))}</TableCell>
                    <TableCell><a className="ui-button ui-button-outline ui-button-sm" href={`/app/admin/organizations/${o.id}`} data-testid="org-open">{tr('Open')}</a></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
    </div>
  )
}

export function AdminOrganization({ id }: { id: string }) {
  const org = useQuery({ queryKey: ['admin', 'crm-org', id], queryFn: () => crm<AdminOrganizationDetail>('GET', `/admin/organizations/${id}`) })
  const o = org.data
  return (
    <AdminPage title={o?.name ?? tr('Organization')}>
      <div data-testid="adm-organization">
        <PageHeader title={o?.name ?? tr('Organization')} description={o?.owner ? tr('Owner: {name}', { name: `${o.owner.name} · ${o.owner.email}` }) : undefined}>
          <a className="ui-button ui-button-outline" href="/app/admin/organizations">{tr('Back')}</a>
        </PageHeader>
        {org.isPending && <p className="adm-muted">{tr('Loading…')}</p>}
        {org.error && <p role="alert" className="ui-field-error">{tr(errorText(org.error))}</p>}
        {o?.workspaces.map((p) => (
          <Card key={p.id} className="adm-table-card" data-testid="org-workspace">
            <CardHeader>
              <CardTitle>{p.name} <Badge variant="secondary">{p.currency}</Badge></CardTitle>
              {p.description && <p className="adm-muted">{p.description}</p>}
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow><TableHead>{tr('Member')}</TableHead><TableHead>{tr('Email')}</TableHead><TableHead>{tr('Role')}</TableHead><TableHead>{tr('Joined')}</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {p.members.map((m) => (
                  <TableRow key={m.user_id}>
                    <TableCell><a href={`/app/admin/users/${m.user_id}/edit`}>{m.name}</a></TableCell>
                    <TableCell>{m.email}</TableCell>
                    <TableCell>{roleText(m.role)}</TableCell>
                    <TableCell>{fmtDate(m.joined_at.slice(0, 10))}</TableCell>
                  </TableRow>
                ))}
                {p.invites.map((i) => (
                  <TableRow key={i.email}>
                    <TableCell className="adm-muted">{tr('Invited')}</TableCell>
                    <TableCell>{i.email}</TableCell>
                    <TableCell>{roleText(i.role)}</TableCell>
                    <TableCell>{fmtDate(i.created_at.slice(0, 10))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="adm-org-counts" data-testid="org-counts">
              {p.counts.map((c) => (
                <span key={c.key}><strong>{c.count}</strong> {tr(c.label)}</span>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </AdminPage>
  )
}
