// Analytics (legacy: pages/analytics.rs): counts only, no revenue. Leads by status, tasks by status and by priority, from GET /analytics/pipeline and /analytics/tasks.
import { CircleCheck, ListChecks, Users } from 'lucide-react'
import type { Count, Distribution, Task, TaskAnalytics } from '../../../shared/schemas'
import { BarChart, Card, CardContent, CardHeader, EmptyState, Loading, LoadError, PageHeader, Progress, StatCard, StatGrid } from '../../components/ui/kit'
import { useCrm } from '../../core/crm'
import { tr } from '../../core/i18n'

const percent = (part: number, total: number) => (total <= 0 ? 0 : Math.max(0, Math.min(100, Math.round((part / total) * 100))))
/** A status as a label: `in_progress` reads "in progress", the empty status is "Unspecified" (the server already says so). */
const labelOf = (c: Count) => (c.label === 'Unspecified' ? tr('Unspecified') : c.label.replace(/_/g, ' '))

function DistributionCard({ id, title, description, counts }: { id: string; title: string; description: string; counts: Count[] }) {
  const total = counts.reduce((n, c) => n + c.count, 0)
  return (
    <Card data-testid={`distribution-${id}`}>
      <CardHeader title={title} description={description} />
      <CardContent>
        <div className="analytics-chart"><BarChart label={title} points={counts.map((c) => ({ label: labelOf(c), value: c.count }))} /></div>
        <ul className="analytics-breakdown">
          {counts.map((c) => {
            const share = percent(c.count, total)
            return (
              <li key={c.label} data-testid="breakdown-row">
                <div className="analytics-breakdown-row">
                  <span className="analytics-breakdown-label">{labelOf(c)}</span>
                  <span className="analytics-breakdown-value"><strong>{c.count}</strong><span className="muted">{share}%</span></span>
                </div>
                <Progress value={share} label={labelOf(c)} />
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}

export function Analytics() {
  const pipeline = useCrm<Distribution>('/analytics/pipeline')
  const tasks = useCrm<TaskAnalytics>('/analytics/tasks')
  const list = useCrm<Task[]>('/tasks')
  const header = <PageHeader title={tr('Analytics')} description={tr('A live snapshot of the leads and tasks currently in your AnvilCode CRM. Counts only; no revenue estimates.')} />
  if (pipeline.error || tasks.error) return <>{header}<LoadError error={pipeline.error ?? tasks.error} /></>
  if (!pipeline.data || !tasks.data) return <>{header}<Loading what="analytics" /></>
  const p = pipeline.data
  const t = tasks.data
  if (p.total === 0 && t.total === 0) return <>{header}<EmptyState title={tr('Nothing to summarize yet')} description={tr('Add leads and tasks and the charts will fill in.')} /></>
  const done = t.by_status.find((c) => c.label === 'done')?.count ?? 0
  const won = p.counts.find((c) => c.label === 'Won')?.count ?? 0
  const urgent = (list.data ?? []).filter((x) => x.priority === 'high' && x.status !== 'done').length
  return (
    <>
      {header}
      <div className="stack">
        <StatGrid>
          <StatCard testid="stat-leads" label={tr('Leads')} value={p.total} icon={<Users size={18} />} tone="orange" hint={tr('{count} won', { count: won })} />
          <StatCard testid="stat-open-tasks" label={tr('Open tasks')} value={t.total - done} icon={<ListChecks size={18} />} tone="teal" hint={tr('{count} high priority', { count: urgent })} />
          <StatCard testid="stat-tasks" label={tr('Tasks')} value={t.total} icon={<CircleCheck size={18} />} tone="info" />
        </StatGrid>
        <div className="analytics-grid">
          <DistributionCard id="leads" title={tr('Leads by status')} description={tr('Current lead records')} counts={p.counts} />
          <DistributionCard id="task-status" title={tr('Tasks by status')} description={tr('Current task records')} counts={t.by_status} />
          <DistributionCard id="task-priority" title={tr('Tasks by priority')} description={tr('Current task records')} counts={t.by_priority} />
        </div>
      </div>
    </>
  )
}
