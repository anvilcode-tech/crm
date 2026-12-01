// The building blocks of the cabinet, in the class names of the ui-kit (src/styles/ui-kit.css: the shadcn new-york look): buttons, cards, fields, tables, stat tiles, dialogs.
// A screen is made of these and nothing else, so every service screen of the lab looks the same. English texts go through tr() at the call.
import { Link, type LinkProps } from '@tanstack/react-router'
import { useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ChevronsUpDown, Search, Loader2 } from 'lucide-react'
import { tr, trPlural } from '../../core/i18n'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

// --- buttons -------------------------------------------------------------------------------------------------------------------------------
type Variant = 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'success' | 'link'
type Size = 'xs' | 'sm' | 'md' | 'lg' | 'icon'
const btn = (variant: Variant, size: Size, className?: string) => cx('ui-button', `ui-button-${variant}`, `ui-button-${size}`, className)

export function Button({ variant = 'default', size = 'md', loading, className, children, ...rest }: ComponentProps<'button'> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button type="button" {...rest} className={btn(variant, size, cx(loading && 'ui-button-loading', className))} disabled={rest.disabled || loading} aria-busy={loading || undefined}>
      {loading && <Loader2 className="ui-button-spinner" size={14} />}
      {children}
    </button>
  )
}

/** A link that looks like a button (`to` is a path of the app). */
export function LinkButton({ variant = 'outline', size = 'md', className, children, ...rest }: LinkProps & { variant?: Variant; size?: Size; className?: string; children?: ReactNode; 'data-testid'?: string }) {
  return (
    <Link {...(rest as LinkProps)} className={btn(variant, size, className)}>
      {children}
    </Link>
  )
}

// --- page pieces ---------------------------------------------------------------------------------------------------------------------------
export function PageHeader({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="ui-page-header">
      <div>
        <h1 className="ui-page-title" data-testid="page-title">{title}</h1>
        {description && <p className="ui-page-description">{description}</p>}
      </div>
      {children && <div className="ui-page-actions">{children}</div>}
    </div>
  )
}

export function Card({ children, className, ...rest }: ComponentProps<'div'>) {
  return <div {...rest} className={cx('ui-card', className)}>{children}</div>
}
export const CardHeader = ({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) => (
  <div className="ui-card-header">
    <h2 className="ui-card-title">{title}</h2>
    {description && <p className="ui-card-description">{description}</p>}
    {action && <div className="ui-card-action">{action}</div>}
  </div>
)
export const CardContent = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('ui-card-content', className)}>{children}</div>

type Tone = 'default' | 'success' | 'warning' | 'destructive' | 'info' | 'secondary' | 'outline'
export const Badge = ({ tone = 'secondary', children, ...rest }: { tone?: Tone; children: ReactNode } & ComponentProps<'span'>) => (
  <span {...rest} className={cx('ui-badge', `ui-badge-${tone}`, rest.className)}>{children}</span>
)

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="ui-stat-grid">{children}</div>
}
export function StatCard({ label, value, hint, icon, tone = 'default', testid }: { label: string; value: ReactNode; hint?: string; icon?: ReactNode; tone?: 'default' | 'success' | 'warning' | 'destructive' | 'info' | 'orange' | 'teal'; testid?: string }) {
  return (
    <div className="ui-stat-card" data-testid={testid}>
      <div className="ui-stat-card-top">
        <span className="ui-stat-card-label">{label}</span>
        {icon && <span className={cx('ui-stat-card-icon', `ui-tone-${tone}`)}>{icon}</span>}
      </div>
      <div className="ui-stat-card-value">{value}</div>
      {hint && <span className="ui-stat-card-hint">{hint}</span>}
    </div>
  )
}

export function DetailList({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="ui-detail-list">
      {rows.map(([k, v]) => (
        <div className="ui-detail-row" key={k}>
          <dt className="muted">{k}</dt>
          <dd style={{ margin: 0 }}>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export const EmptyState = ({ title, description, children }: { title: string; description?: string; children?: ReactNode }) => (
  <div className="ui-empty-state" data-testid="empty-state">
    <strong style={{ color: 'var(--foreground)' }}>{title}</strong>
    {description && <span>{description}</span>}
    {children}
  </div>
)

export const Loading = ({ what }: { what: string }) => (
  <div role="status" className="ui-loading" data-testid="loading">
    <span className="ui-sr-only">{tr('Loading {what}…', { what: tr(what) })}</span>
    <div className="ui-skeleton" style={{ height: 16 }} />
    <div className="ui-skeleton" style={{ height: 16 }} />
    <div className="ui-skeleton" style={{ height: 16, width: '75%' }} />
  </div>
)

export const LoadError = ({ error }: { error: unknown }) => (
  <p role="alert" className="ui-field-error" data-testid="load-error">{tr(error instanceof Error ? error.message : String(error))}</p>
)

export function Alert({ tone = 'info', children }: { tone?: 'info' | 'success' | 'warning' | 'danger'; children: ReactNode }) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('ui-alert', `ui-alert-${tone}`)}>
      <div className="ui-alert-body">{children}</div>
    </div>
  )
}

export function Progress({ value, label }: { value: number; label?: string }) {
  return (
    <div className="ui-progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="ui-progress-indicator" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  )
}

// --- forms ---------------------------------------------------------------------------------------------------------------------------------
export function Form({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <form className="ui-form" noValidate onSubmit={(e) => (e.preventDefault(), onSubmit())}>
      {children}
    </form>
  )
}
export const FieldGroup = ({ children }: { children: ReactNode }) => <div className="ui-field-group">{children}</div>
export const FormActions = ({ children }: { children: ReactNode }) => <div className="ui-form-actions">{children}</div>

/** A labelled field: the label, the control (pass it `id`), a hint and the message of a failed check. */
export function Field({ label, id, error, description, children }: { label: string; id: string; error?: string | null; description?: string; children: ReactNode }) {
  return (
    <div className="ui-field" data-invalid={!!error || undefined}>
      <label className="ui-label" htmlFor={id}>{label}</label>
      {children}
      {description && <span className="ui-field-description">{description}</span>}
      {error && <span role="alert" className="ui-field-error" data-testid={`error-${id}`}>{error}</span>}
    </div>
  )
}
export const Input = (p: ComponentProps<'input'>) => <input {...p} className={cx('ui-input', p.className)} />
export const Textarea = (p: ComponentProps<'textarea'>) => <textarea {...p} className={cx('ui-textarea-control', p.className)} />
export function Select({ options, ...p }: ComponentProps<'select'> & { options: readonly (string | { value: string; label: string })[] }) {
  return (
    <select {...p} className={cx('ui-select-control', p.className)}>
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value
        return <option key={v} value={v}>{typeof o === 'string' ? o : o.label}</option>
      })}
    </select>
  )
}
export const FormError = ({ error }: { error: string | null | undefined }) => (error ? <p role="alert" className="ui-field-error" data-testid="form-error">{error}</p> : null)

// --- dialogs -------------------------------------------------------------------------------------------------------------------------------
export function Dialog({ open, title, description, onClose, children }: { open: boolean; title: string; description?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="ui-dialog" data-testid="dialog" onClose={onClose} onCancel={onClose}>
      <div className="ui-dialog-header">
        <h2 className="ui-dialog-title">{title}</h2>
        {description && <p className="ui-dialog-description">{description}</p>}
      </div>
      {open && children}
    </dialog>
  )
}

/** The Delete button of a detail page: asks first (the text is the legacy one, e.g. "Delete this task?"). */
export function DeleteButton({ confirm, pending, onConfirm, label }: { confirm: string; pending?: boolean; onConfirm: () => void; label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="destructive" disabled={pending} onClick={() => setOpen(true)} data-testid="delete">{label ?? tr('Delete')}</Button>
      <Dialog open={open} title={confirm} onClose={() => setOpen(false)}>
        <div className="ui-dialog-footer">
          <Button variant="outline" onClick={() => setOpen(false)} data-testid="delete-cancel">{tr('Cancel')}</Button>
          <Button variant="destructive" data-testid="delete-confirm" onClick={() => (setOpen(false), onConfirm())}>{label ?? tr('Delete')}</Button>
        </div>
      </Dialog>
    </>
  )
}

// --- the data table ------------------------------------------------------------------------------------------------------------------------
export interface Column<T> {
  key: string
  label: string
  render: (row: T) => ReactNode
  /** the value the column sorts by (none = not sortable) */
  sort?: (row: T) => string | number
  /** the value a facet filter groups by (none = no facet) */
  facet?: (row: T) => string
}
const PAGE_SIZES = [10, 20, 50]

/** A server-driven page of a table (the contacts): the screen owns the state and asks the server on every change. */
export interface ServerTable {
  total: number
  page: number
  pageSize: number
  onPage: (p: number) => void
  onPageSize: (s: number) => void
  query: string
  onQuery: (q: string) => void
  sort: { key: string; desc: boolean } | null
  onSort: (key: string) => void
  facetColumn?: string
  facetOptions?: { name: string; count: number }[]
  facet: string | null
  onFacet: (v: string | null) => void
  loading?: boolean
}

/**
 * The list of a collection: a search box, a facet filter, sortable columns, a page size and a pager. Without `server` everything is done here, on the rows it is given;
 * with `server` the rows are the current page and the screen handles search, sort, filter and paging.
 */
export function DataTable<T>({ id, label, columns, rows, rowId, href, searchText, placeholder, entity, server, empty }: {
  id: string
  label: string
  columns: Column<T>[]
  rows: T[]
  rowId: (r: T) => string
  /** the detail page of a row */
  href?: (r: T) => LinkProps
  searchText?: (r: T) => string
  placeholder?: string
  entity: string
  server?: ServerTable
  empty?: ReactNode
}) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(null)
  const [facetV, setFacetV] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(PAGE_SIZES[1]!)
  const facetCol = columns.find((c) => c.facet)
  const facetOptions = useMemo(() => {
    if (!facetCol?.facet) return []
    const m = new Map<string, number>()
    for (const r of rows) m.set(facetCol.facet(r), (m.get(facetCol.facet(r)) ?? 0) + 1)
    return [...m].filter(([k]) => k).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }))
  }, [rows, facetCol])

  const view = useMemo(() => {
    if (server) return rows
    let out = rows
    const needle = q.trim().toLowerCase()
    if (needle && searchText) out = out.filter((r) => searchText(r).toLowerCase().includes(needle))
    if (facetCol?.facet && facetV) out = out.filter((r) => facetCol.facet!(r) === facetV)
    const col = sort && columns.find((c) => c.key === sort.key)
    if (col?.sort) {
      const f = col.sort
      out = [...out].sort((a, b) => {
        const x = f(a), y = f(b)
        const o = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
        return sort!.desc ? -o : o
      })
    }
    return out
  }, [rows, q, sort, facetV, server, columns, searchText, facetCol])

  const total = server ? server.total : view.length
  const pageSize = server ? server.pageSize : size
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const cur = server ? server.page : Math.min(page, pages - 1)
  const shown = server ? view : view.slice(cur * pageSize, cur * pageSize + pageSize)
  const sortState = server ? server.sort : sort
  const query = server ? server.query : q
  const facetValue = server ? server.facet : facetV
  const facetOpts = server ? (server.facetOptions ?? []) : facetOptions
  const showFacet = server ? !!server.facetColumn : !!facetCol
  const facetLabel = server ? columns.find((c) => c.key === server.facetColumn)?.label : facetCol?.label

  const setQuery = (v: string) => (server ? server.onQuery(v) : (setQ(v), setPage(0)))
  const toggleSort = (key: string) => (server ? server.onSort(key) : setSort((s) => (s?.key === key ? (s.desc ? null : { key, desc: true }) : { key, desc: false })))
  const setFacet = (v: string | null) => (server ? server.onFacet(v) : (setFacetV(v), setPage(0)))
  const goPage = (p: number) => (server ? server.onPage(p) : setPage(p))
  const setPageSize = (s: number) => (server ? server.onPageSize(s) : (setSize(s), setPage(0)))

  return (
    <div className="ui-data-table" data-testid={`table-${id}`} data-loading={server?.loading || undefined}>
      <div className="ui-data-toolbar">
        <div className="ui-data-search">
          <Search size={16} className="ui-icon" />
          <input className="ui-input" type="search" aria-label={placeholder ?? label} placeholder={placeholder} value={query} data-testid={`search-${id}`} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {showFacet && facetOpts.length > 0 && (
          <details className="ui-facet">
            <summary className="ui-button ui-button-outline ui-button-sm ui-facet-button" data-testid={`facet-${id}`}>
              {facetLabel}
              {facetValue && <span className="ui-facet-active">1</span>}
            </summary>
            <div className="ui-facet-panel">
              <div className="ui-facet-heading">{facetLabel}</div>
              <button type="button" className="ui-facet-option" data-testid={`facet-${id}-all`} onClick={(e) => (setFacet(null), e.currentTarget.closest('details')?.removeAttribute('open'))}>{tr('All')}</button>
              {facetOpts.map((o) => (
                <button type="button" key={o.name} className="ui-facet-option" data-testid={`facet-${id}-option`} data-active={facetValue === o.name || undefined} onClick={(e) => (setFacet(o.name), e.currentTarget.closest('details')?.removeAttribute('open'))}>
                  <span>{o.name}</span>
                  <span className="ui-facet-count">{o.count}</span>
                </button>
              ))}
            </div>
          </details>
        )}
      </div>
      <div className="ui-data-scroll">
        <table className="ui-table" aria-label={label}>
          <thead>
            <tr>
              {columns.map((c) => {
                const sortable = server ? true : !!c.sort
                return (
                  <th key={c.key} aria-sort={sortState?.key === c.key ? (sortState.desc ? 'descending' : 'ascending') : undefined}>
                    {sortable ? (
                      <button type="button" className="ui-resource-sort" data-testid={`sort-${c.key}`} onClick={() => toggleSort(c.key)}>
                        {c.label}
                        <ChevronsUpDown size={14} className={cx('ui-icon', sortState?.key !== c.key && 'ui-sort-idle')} />
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td className="ui-resource-empty" colSpan={columns.length} data-testid="no-rows">{empty ?? tr('No {entity} found.', { entity: tr(entity) })}</td>
              </tr>
            ) : (
              shown.map((r) => (
                <tr key={rowId(r)} data-testid="row" data-id={rowId(r)}>
                  {columns.map((c, i) => (
                    <td key={c.key}>{i === 0 && href ? <Link {...href(r)} className="ui-resource-link">{c.render(r)}</Link> : c.render(r)}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="ui-resource-footer">
        <span data-testid={`count-${id}`}>{trPlural('{n} {entity}', '{n} {entity}', total, { entity: tr(entity) })}</span>
        <div className="ui-data-footer-controls">
          <label className="ui-data-rows">
            <span>{tr('Rows per page')}</span>
            <select className="ui-select-control ui-data-rows-select" value={pageSize} data-testid={`page-size-${id}`} onChange={(e) => setPageSize(Number(e.target.value))}>
              {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <span>{tr('Page {page} of {pages}', { page: cur + 1, pages })}</span>
          <div className="ui-resource-pager">
            <Button variant="outline" size="icon" aria-label={tr('Previous page')} data-testid={`prev-${id}`} disabled={cur <= 0} onClick={() => goPage(cur - 1)}><ChevronLeft size={16} /></Button>
            <Button variant="outline" size="icon" aria-label={tr('Next page')} data-testid={`next-${id}`} disabled={cur >= pages - 1} onClick={() => goPage(cur + 1)}><ChevronRight size={16} /></Button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The cell of a person: initials, the name and a line under it. */
export function Person({ name, sub }: { name: string; sub?: string }) {
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')
  return (
    <span className="ui-person">
      <span className="ui-person-avatar" style={{ ['--hue' as string]: hue }}>{initials}</span>
      <span className="ui-person-text">
        <span className="ui-person-name">{name}</span>
        {sub && <span className="ui-person-sub">{sub}</span>}
      </span>
    </span>
  )
}
export const Dash = () => <span className="muted">—</span>
export const orDash = (v: string | null | undefined) => (v && v.trim() ? v : <Dash />)

// --- a small bar chart (the distributions of the analytics and the overview) ------------------------------------------------------------------
export function BarChart({ points, label }: { points: { label: string; value: number }[]; label: string }) {
  const w = 480, h = 180, pad = 24
  const max = Math.max(1, ...points.map((p) => p.value))
  const slot = (w - pad * 2) / Math.max(1, points.length)
  const bar = Math.min(48, slot * 0.6)
  const uid = useId()
  return (
    <figure className="ui-chart" aria-label={label}>
      <svg className="ui-chart-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-labelledby={uid}>
        <title id={uid}>{label}</title>
        <line className="ui-chart-axis" x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} />
        {points.map((p, i) => {
          const bh = ((h - pad * 2) * p.value) / max
          const x = pad + slot * i + (slot - bar) / 2
          return (
            <g key={p.label}>
              <rect className="ui-chart-bar" x={x} y={h - pad - bh} width={bar} height={bh} data-testid="chart-bar" />
              <text className="ui-chart-label" x={x + bar / 2} y={h - 6} textAnchor="middle">{p.label.length > 11 ? p.label.slice(0, 10) + '…' : p.label}</text>
            </g>
          )
        })}
      </svg>
    </figure>
  )
}
