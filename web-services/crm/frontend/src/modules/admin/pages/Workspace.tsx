// /app/admin/workspace: the records of every collection of the CRM (GET /api/crm/stats), in the shell of the shared admin.
import { AdminPage } from '@lab/admin/layout'
import { tr } from '@lab/admin/host'
import { Button, Card, CardHeader, CardTitle, PageHeader, Progress, StatCard, StatGrid } from '@lab/admin/ui/primitives'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@lab/admin/ui/table'
import { useQuery } from '@tanstack/react-query'
import type { Stats } from '../../../../shared/schemas'
import { crm, errorText } from '../../../core/crm'

export function AdminWorkspace() {
  return (
    <AdminPage title={tr('Workspace data')}>
      <Content />
    </AdminPage>
  )
}

function Content() {
  const stats = useQuery({ queryKey: ['admin', 'crm-stats'], queryFn: () => crm<Stats>('GET', '/stats') })
  const d = stats.data
  const largest = Math.max(1, ...(d?.collections.map((c) => c.count) ?? [1]))
  const busiest = d?.collections.reduce((a, c) => (c.count > a.count ? c : a), d.collections[0]!)
  return (
    <div data-testid="adm-workspace">
      <PageHeader title={tr('Workspace data')} description={tr('Records in every AnvilCode CRM collection.')}>
        <Button variant="outline" onClick={() => void stats.refetch()}>{tr('Refresh')}</Button>
      </PageHeader>
      {stats.isPending && <p className="adm-muted">{tr('Loading…')}</p>}
      {stats.error && <p role="alert" className="ui-field-error">{tr(errorText(stats.error))}</p>}
      {d && (
        <>
          <StatGrid>
            <StatCard label={tr('Records')} value={d.total} icon="activity" data-testid="stat-records" />
            <StatCard label={tr('Collections')} value={d.collections.length} icon="flag" tone="info" />
            {busiest && <StatCard label={tr('Largest collection')} value={busiest.count} icon="circle-check" tone="success" />}
          </StatGrid>
          <Card className="adm-table-card">
            <CardHeader><CardTitle>{tr('Collections')}</CardTitle></CardHeader>
            <Table>
              <TableHeader>
                <TableRow><TableHead>{tr('Collection')}</TableHead><TableHead>{tr('Records')}</TableHead><TableHead>{tr('Share of the largest')}</TableHead><TableHead /></TableRow>
              </TableHeader>
              <TableBody>
                {d.collections.map((c) => (
                  <TableRow key={c.key} data-testid="collection-row">
                    <TableCell>{c.label}</TableCell>
                    <TableCell>{c.count}</TableCell>
                    <TableCell><Progress value={Math.floor((c.count * 100) / largest)} label={c.label} size="sm" /></TableCell>
                    <TableCell><a className="ui-button ui-button-outline ui-button-sm" href={c.path}>{tr('Open')}</a></TableCell>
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
