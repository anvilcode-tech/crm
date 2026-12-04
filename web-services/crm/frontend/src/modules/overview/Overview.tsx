// The first screen (legacy: pages/dashboard.rs): the open leads, tasks and tickets, the contacts, the leads by stage and the latest tasks, from GET /api/crm/overview.
import { Link } from '@tanstack/react-router'
import { Building2, Contact, LifeBuoy, ListChecks, ShoppingCart, Users } from 'lucide-react'
import type { Overview as OverviewData } from '../../../shared/schemas'
import { BarChart, Card, CardContent, CardHeader, EmptyState, Loading, LoadError, PageHeader, StatCard, StatGrid } from '../../components/ui/kit'
import { useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'
import { useCurrentWorkspace } from '../../core/workspace'

export function Overview() {
  const q = useCrm<OverviewData>('/overview')
  const workspace = useCurrentWorkspace().workspace
  return (
    <>
      <PageHeader title={workspace?.name ?? tr('Overview')} description={tr('A live summary of customers, orders, leads, tasks and support in this workspace.')} />
      {q.isPending ? (
        <Loading what="overview" />
      ) : q.error ? (
        <LoadError error={q.error} />
      ) : (
        <div className="stack" data-testid="overview">
          <StatGrid>
            <StatCard testid="stat-customers" label={tr('Customers')} value={q.data.customers} icon={<Building2 size={18} />} />
            <StatCard testid="stat-open-orders" label={tr('Open orders')} value={q.data.open_orders} icon={<ShoppingCart size={18} />} tone="orange" />
            <StatCard testid="stat-open-leads" label={tr('Open leads')} value={q.data.open_leads} icon={<Users size={18} />} />
            <StatCard testid="stat-open-tasks" label={tr('Open tasks')} value={q.data.open_tasks} icon={<ListChecks size={18} />} tone="teal" />
            <StatCard testid="stat-contacts" label={tr('Contacts')} value={q.data.contacts} icon={<Contact size={18} />} tone="info" />
            <StatCard testid="stat-open-tickets" label={tr('Open tickets')} value={q.data.open_tickets} icon={<LifeBuoy size={18} />} tone="orange" />
          </StatGrid>
          <div className="analytics-grid">
            <Card data-testid="leads-by-stage">
              <CardHeader title={tr('Leads by stage')} description={tr('How many leads sit in each status.')} />
              <CardContent><BarChart label={tr('Leads by stage')} points={q.data.leads_by_status.map((c) => ({ label: tr(c.label), value: c.count }))} /></CardContent>
            </Card>
            <Card data-testid="recent-tasks">
              <CardHeader title={tr('Recent tasks')} />
              <CardContent>
                {q.data.recent_tasks.length === 0 ? (
                  <EmptyState title={tr('No tasks yet')} />
                ) : (
                  <ul className="analytics-breakdown">
                    {q.data.recent_tasks.map((t) => (
                      <li key={t.id} className="reminder-row" data-testid="recent-task">
                        <span>
                          <small className="muted">{tr('Task')}</small>
                          <Link to="/app/tasks/$id" params={{ id: t.id }} className="ui-resource-link">{t.title}</Link>
                        </span>
                        <span className="muted">{t.status.replace(/_/g, ' ')}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  )
}
