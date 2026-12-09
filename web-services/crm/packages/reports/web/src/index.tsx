/**
 * @anvilcrm/reports: the UI half of the reports package. It needs the backend module `reports` (packages/reports/server) in the build and knows no other module:
 * the counters come from whatever modules the build has.
 */
import { api, apiBlob, Button, Card, defineModule, download, Empty, ErrorText, formatDate, formatNumber, Link, Page, Stat, Table, tr, useQuery, useShell } from '@anvilcrm/web-sdk'
import { useState } from 'react'

import { ru } from './ru.ts'

export interface Summary {
  workspace: string
  generated_at: string
  days: number
  modules: { id: string; label: string; version: string }[]
  counts: { key: string; label: string; count: number }[]
  activity: { kind: string; count: number }[]
  per_day: { day: string; count: number }[]
}

function useSummary() {
  const { workspace } = useShell()
  return useQuery({ queryKey: ['reports', 'summary', workspace.id], queryFn: () => api<Summary>('/reports/summary') })
}

function DownloadPdf() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      const blob = await apiBlob('/reports/summary.pdf')
      download(blob, `anvilcrm-report-${new Date().toISOString().slice(0, 10)}.pdf`)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button onClick={() => void run()} disabled={busy} data-testid="report-pdf">
        {busy ? tr('Preparing...') : tr('Download PDF')}
      </Button>
      <ErrorText error={error} />
    </>
  )
}

function ReportsPage() {
  const summary = useSummary()
  const s = summary.data
  const max = Math.max(1, ...(s?.per_day.map((d) => d.count) ?? []))
  return (
    <Page title={tr('Reports')} actions={<DownloadPdf />}>
      <ErrorText error={summary.error} />
      {s && (
        <>
          <p className="ac-muted">{tr('Activity of the last {days} days, records as of now.', { days: s.days })}</p>
          <div className="ui-stat-grid" data-testid="report-counts">
            {s.counts.map((c) => (
              <Stat key={c.key} label={tr(c.label)} value={formatNumber(c.count)} />
            ))}
          </div>
          <div className="ac-grid">
            <Card title={tr('Activity by kind')}>
              {s.activity.length === 0 ? (
                <Empty>{tr('Nothing happened in this period.')}</Empty>
              ) : (
                <Table
                  rows={s.activity}
                  rowKey={(a) => a.kind}
                  columns={[
                    { header: tr('Event'), cell: (a) => <code>{a.kind}</code> },
                    { header: tr('Count'), cell: (a) => formatNumber(a.count), align: 'right' },
                  ]}
                />
              )}
            </Card>
            <Card title={tr('Activity by day')}>
              {s.per_day.length === 0 ? (
                <Empty>{tr('Nothing happened in this period.')}</Empty>
              ) : (
                <div className="ac-bars">
                  {s.per_day.map((d) => (
                    <div className="ac-bar" key={d.day}>
                      <span className="ac-muted">{formatDate(d.day)}</span>
                      <div className="ac-bar-fill" style={{ width: `${(100 * d.count) / max}%` }} />
                      <b>{formatNumber(d.count)}</b>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card title={tr('Modules of this build')}>
              <Table
                rows={s.modules}
                rowKey={(m) => m.id}
                columns={[
                  { header: tr('Module'), cell: (m) => tr(m.label) },
                  { header: tr('Version'), cell: (m) => m.version, align: 'right' },
                ]}
              />
            </Card>
          </div>
        </>
      )}
    </Page>
  )
}

function AtAGlance() {
  const summary = useSummary()
  return (
    <Card title={tr('At a glance')} actions={<Link to="/app/reports">{tr('Reports')}</Link>}>
      <ErrorText error={summary.error} />
      <div className="ui-stat-grid">
        {summary.data?.counts.map((c) => (
          <Stat key={c.key} label={tr(c.label)} value={formatNumber(c.count)} />
        ))}
      </div>
    </Card>
  )
}

export default defineModule({
  id: 'reports',
  label: 'Reports',
  nav: [{ to: '/app/reports', label: 'Summary', icon: 'reports', permission: 'reports.view' }],
  routes: [{ path: 'reports', component: ReportsPage }],
  widgets: [{ id: 'glance', component: AtAGlance, permission: 'reports.view' }],
  translations: { ru },
})
