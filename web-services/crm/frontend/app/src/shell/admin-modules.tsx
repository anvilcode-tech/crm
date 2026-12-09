/**
 * The admin page "Modules" (`/app/admin/modules`, group System, admin permission `system.modules.list`): what this installation runs. Every module of the
 * backend build with its version, its UI package (in this frontend build or not), its dependencies and its migrations (`GET /api/admin/modules`); the modules
 * that left the build but keep their tables; the event outbox. Click a module for its migrations, permissions, record kinds and handled events.
 */
import { api, Card, Empty, ErrorText, formatDate, formatNumber, Stat, StatGrid, Table, tr, useQuery } from '@anvilcrm/web-sdk'
import { useContext, useState } from 'react'

import { ModulesContext } from './modules-context.ts'

type MigrationStatus = 'applied' | 'pending' | 'changed' | 'removed'

interface MigrationRow {
  version: number
  name: string
  status: MigrationStatus
  applied_at: string | null
}

interface ModuleRow {
  id: string
  label: string
  version: string
  /** a part of the core (`core`, `contacts`): always in the build */
  core: boolean
  /** the modules whose events it handles (`*`: every module); information only, a module needs nothing but the core */
  works_with: string[]
  in_build: boolean
  permissions: string[]
  admin_permissions: string[]
  record_kinds: string[]
  subscribes: string[]
  migrations: MigrationRow[]
}

interface Answer {
  total: number
  items: ModuleRow[]
  outbox: { pending: number; oldest_pending: string | null; processed_day: number; last_processed: string | null }
}

const STATUS_LABEL: Record<MigrationStatus, string> = { applied: 'Applied', pending: 'Pending', changed: 'Changed', removed: 'Not in the code' }

function MigrationBadge({ status }: { status: MigrationStatus }) {
  return <span className={`ac-mig ac-mig-${status}`}>{tr(STATUS_LABEL[status])}</span>
}

/** "3 of 3 applied", or how many wait or differ. */
function MigrationSummary({ m }: { m: ModuleRow }) {
  const count = (s: MigrationStatus) => m.migrations.filter((x) => x.status === s).length
  const applied = count('applied')
  const bad = count('pending') + count('changed')
  if (m.migrations.length === 0) return <span className="ac-muted">{tr('No tables')}</span>
  return (
    <span className={bad ? 'ac-mig ac-mig-pending' : 'ac-mig ac-mig-applied'} data-testid="module-migrations">
      {tr('{applied} of {total} applied', { applied: String(applied), total: String(m.migrations.filter((x) => x.status !== 'removed').length) })}
    </span>
  )
}

export function ModulesStatus() {
  const ui = useContext(ModulesContext)
  const data = useQuery({ queryKey: ['admin', 'modules'], queryFn: () => api<Answer>('/admin/modules') })
  const [open, setOpen] = useState<string | null>(null)
  const items = data.data?.items ?? []
  const built = items.filter((m) => m.in_build)
  const gone = items.filter((m) => !m.in_build)
  const all = built.flatMap((m) => m.migrations)
  const waiting = all.filter((x) => x.status === 'pending' || x.status === 'changed').length
  const hasUi = (id: string) => id === 'core' || ui.some((u) => (u.backend === undefined ? u.id : u.backend) === id)
  const picked = items.find((m) => m.id === open)
  const labelOf = (id: string) => (id === '*' ? tr('Every module') : tr(items.find((m) => m.id === id)?.label ?? id))
  const outbox = data.data?.outbox
  return (
    <div className="ac-form" data-testid="admin-modules">
      <ErrorText error={data.error} />
      {data.data && (
        <StatGrid>
          <Stat label={tr('Modules in the build')} value={formatNumber(built.length)} />
          <Stat label={tr('Migrations applied')} value={formatNumber(all.filter((x) => x.status === 'applied').length)} />
          <Stat label={tr('Waiting or changed')} value={<span className={waiting ? 'ac-bad' : undefined}>{formatNumber(waiting)}</span>} />
          <Stat
            label={tr('Events waiting')}
            value={<span className={outbox?.pending ? 'ac-bad' : undefined}>{formatNumber(outbox?.pending ?? 0)}</span>}
            hint={outbox?.last_processed ? tr('last handled {date}', { date: formatDate(outbox.last_processed) }) : undefined}
          />
        </StatGrid>
      )}
      {data.isSuccess && built.length === 0 ? (
        <Empty>{tr('No modules.')}</Empty>
      ) : (
        <div className="ac-scroll">
          <Table
            rows={built}
            rowKey={(m) => m.id}
            onRowClick={(m) => setOpen(open === m.id ? null : m.id)}
            columns={[
              {
                header: tr('Module'),
                cell: (m) => (
                  <span data-module={m.id}>
                    <b>{tr(m.label)}</b> <span className="ac-muted">{m.id}</span>
                    {m.core && (
                      <>
                        {' '}
                        <span className="ac-core-badge" data-testid="module-core">
                          {tr('Core')}
                        </span>
                      </>
                    )}
                  </span>
                ),
              },
              { header: tr('Version'), cell: (m) => m.version },
              { header: tr('Interface'), cell: (m) => (hasUi(m.id) ? tr('Yes') : <span className="ac-muted">{tr('Server only')}</span>) },
              { header: tr('Works with'), cell: (m) => (m.works_with.length ? m.works_with.map(labelOf).join(', ') : '—') },
              { header: tr('Migrations'), cell: (m) => <MigrationSummary m={m} /> },
              { header: tr('Record kinds'), cell: (m) => formatNumber(m.record_kinds.length), align: 'right' },
            ]}
          />
        </div>
      )}
      {picked && <ModuleDetails m={picked} />}
      {gone.length > 0 && (
        <Card title={tr('Not in this build')} description={tr('These modules left the build. Their tables and migrations stay; built in again, a module continues from there.')}>
          <ul className="ac-list" data-testid="modules-gone">
            {gone.map((m) => (
              <li key={m.id}>
                <button type="button" className="ac-linkish" onClick={() => setOpen(m.id)}>
                  {m.id}
                </button>{' '}
                <span className="ac-muted">{tr('Migrations: {n}', { n: String(m.migrations.length) })}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}

function ModuleDetails({ m }: { m: ModuleRow }) {
  const lists: [string, string[]][] = [
    [tr('Permissions'), m.permissions],
    [tr('Admin permissions'), m.admin_permissions],
    [tr('Record kinds'), m.record_kinds],
    [tr('Handles events'), m.subscribes],
    [tr('Works with'), m.works_with],
  ]
  return (
    <Card title={`${tr(m.label)} · ${m.id}${m.version ? ` ${m.version}` : ''}`}>
      <div className="ac-module-details" data-testid="module-details">
        <div>
          <h4>{tr('Migrations')}</h4>
          {m.migrations.length === 0 ? (
            <p className="ac-muted">{tr('No tables')}</p>
          ) : (
            <Table
              rows={m.migrations}
              rowKey={(x) => String(x.version)}
              columns={[
                { header: '#', cell: (x) => x.version },
                { header: tr('File'), cell: (x) => <code>{x.name}</code> },
                { header: tr('Status'), cell: (x) => <MigrationBadge status={x.status} /> },
                { header: tr('Applied'), cell: (x) => (x.applied_at ? formatDate(x.applied_at) : '—'), align: 'right' },
              ]}
            />
          )}
        </div>
        <dl className="ac-module-lists">
          {lists.map(([label, values]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{values.length ? values.map((v) => <code key={v}>{v}</code>) : <span className="ac-muted">—</span>}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  )
}
