// What the admin pages share (the `ui.rs` of packages/admin_ui): the error banner, the table card with its search box, the list of role / permission badges,
// the row actions, a check list and a helper that runs a write and shows its error.
import { useNavigate, useParams } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { tr } from '../host.ts'
import { adminApi, humanError, usePermissions, useReloadAll } from '../api.ts'
import { AdminPage, type AdminTrail } from '../layout.tsx'
import { Alert, Badge, Card, CardAction, CardContent, CardHeader, CardTitle, PageHeader } from '../ui/primitives.tsx'
import { Checkbox, SearchInput } from '../ui/forms.tsx'
import { Table } from '../ui/table.tsx'

export function ErrorBanner({ error }: { error: string }) {
  return error ? <Alert variant="danger" data-testid="adm-error">{error}</Alert> : null
}

/** Runs a write: the error text of a failure is shown in the banner; `done` runs on success, then every list loads again. */
export function useAct() {
  const [error, setError] = useState('')
  const reloadAll = useReloadAll()
  const act = async (fn: () => Promise<unknown>, done?: () => void) => {
    try {
      await fn()
      setError('')
      done?.()
      await reloadAll()
    } catch (e) {
      setError(humanError(e))
    }
  }
  return { error, setError, act }
}

/** A table in a card with a title, a search box and an empty hint. `children` are the TableHeader / TableBody. */
export function TableCard({ title, empty, emptyText, query, onQuery, placeholder, note, compact, actions, children, ...rest }: { title: string; compact?: boolean; actions?: ReactNode; empty: boolean; emptyText: string; query?: string; onQuery?: (v: string) => void; placeholder?: string; note?: string; children: ReactNode; 'data-testid'?: string }) {
  return (
    <Card className={compact ? 'adm-table-card adm-table-card--fit' : 'adm-table-card'} {...rest}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardAction><div className="adm-search-pair">{actions}{onQuery && <SearchInput value={query ?? ''} onChange={onQuery} placeholder={placeholder ?? tr('Search…')} aria-label={placeholder ?? tr('Search')} data-testid="adm-search" />}</div></CardAction>
      </CardHeader>
      <Table>{children}</Table>
      {empty && <p className="adm-empty" data-testid="adm-empty">{emptyText}</p>}
      {note && <p className="adm-empty" data-testid="adm-note">{note}</p>}
    </Card>
  )
}

/** Role / permission names as small badges. */
export function BadgeList({ names }: { names: string[] }) {
  if (!names.length) return <span className="adm-muted">—</span>
  return <div className="adm-badges">{names.map((n) => <Badge key={n} variant="secondary">{n}</Badge>)}</div>
}

/** One checkbox of a list of ids (`value` is the list, `onChange` gets the new one). */
export function CheckItem({ id, label, value, onChange, disabled }: { id: string; label: string; value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  return <Checkbox label={label} checked={value.includes(id)} disabled={disabled} labelTestId="adm-check" onChange={(on) => onChange(on ? [...value.filter((x) => x !== id), id] : value.filter((x) => x !== id))} />
}

export const FormActions = ({ children }: { children: ReactNode }) => <div className="adm-form-actions">{children}</div>

// --- create and edit PAGES ---------------------------------------------------------------------------------------------------------------
// The design rule of the admin (web-services/admin-design.md): creating and editing an item is a PAGE of its own with its own address, never a dialog. The list has the
// "Create ..." button and the row action "Edit", both lead to `<list>/new` and `<list>/<id>/edit`; the page has the breadcrumbs `Admin > List > New / Edit ...`, the title, one
// card with the form and, at the bottom of the card, Cancel (back to the list) and Save (back to the list with a toast). Deleting stays a confirmation dialog.

/** The body of a create / edit page: the page header and one card with the form. */
export function FormPage({ title, description, children, ...rest }: { title: string; description?: string; children: ReactNode; 'data-testid'?: string }) {
  return (
    <div {...rest}>
      <PageHeader title={title} description={description} />
      <Card className="adm-form-card"><CardContent>{children}</CardContent></Card>
    </div>
  )
}

/** Goes to an address of the admin (a create or edit page, from a button of the list). */
export function useGo() {
  const navigate = useNavigate()
  return (to: string, search?: object) => void navigate({ to: to as never, search: (search ?? {}) as never })
}

/** Goes back to a list (after Save and Cancel). */
export function useBackTo(href: string, search?: object) {
  const navigate = useNavigate()
  return () => void navigate({ to: href as never, search: (search ?? {}) as never })
}

/**
 * The gate of a create / edit page: `AdminPage` with the breadcrumbs, the permission of the action (`create` for new, `edit` for an existing item), the item loaded by the
 * `id` of the address (`GET <path>/<id>`, 404 shows "not found"), and `children(existing)` once it is there (`null` for a new item).
 */
export function ItemPage<T>({ mode, title, list, listHref, permission, path, from, children }: {
  mode: 'new' | 'edit'
  title: string
  list: string // the title of the list page ("Users")
  listHref: string
  permission: string
  path: (id: string) => string
  from: string
  children: (existing: T | null) => ReactNode
}) {
  return (
    <AdminPage title={title} permission={permission} trail={[{ label: list, href: listHref } satisfies AdminTrail]}>
      {mode === 'new' ? children(null) : <Loaded path={path} from={from} listHref={listHref}>{children as (e: unknown) => ReactNode}</Loaded>}
    </AdminPage>
  )
}

function Loaded({ path, from, listHref, children }: { path: (id: string) => string; from: string; listHref: string; children: (existing: unknown) => ReactNode }) {
  const { id } = useParams({ strict: false }) as { id?: string }
  const q = useQuery({ queryKey: ['admin', 'list', 'item', path(id ?? '')], enabled: !!id, queryFn: () => adminApi<unknown>('GET', path(id ?? ''), from), retry: false })
  if (q.isError) return <Alert variant="warning" title={tr('Not found')} data-testid="adm-not-found">{tr('This item does not exist (any more).')} <a href={listHref}>{tr('Back to the list')}</a></Alert>
  if (!q.data) return <p className="adm-muted">{tr('Loading…')}</p>
  return <>{children(q.data)}</>
}

/** For the pages that load their item from the list of its kind (a role, a permission): finds it by the `id` of the address. */
export function useFromList<T extends { id: string }>(items: T[], loaded: boolean): { item: T | null; id: string; loaded: boolean } {
  const { id } = useParams({ strict: false }) as { id?: string }
  return { item: items.find((i) => i.id === id) ?? null, id: id ?? '', loaded }
}

// --- sortable columns ----------------------------------------------------------------------------------------------------------------------
// The head of a column that sorts the table: a click sorts it ascending, the next one descending, and so on; the arrow shows the state. `useSort()` keeps the state and sorts rows.
export type SortState = { key: string; dir: 'asc' | 'desc' } | null

export function useSort<T>(values: Record<string, (row: T) => string | number>) {
  const [sort, setSort] = useState<SortState>(null)
  const toggle = (key: string) => setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }))
  const apply = (rows: T[]): T[] => {
    if (!sort) return rows
    const get = values[sort.key]
    if (!get) return rows
    const sign = sort.dir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b)
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sign
    })
  }
  return { sort, toggle, apply }
}

export function SortHead({ label, name, sort, onSort }: { label: string; name: string; sort: SortState; onSort: (name: string) => void }) {
  const on = sort?.key === name
  return (
    <th className="ui-table-head" aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="adm-sort" data-testid={`adm-sort-${name}`} data-dir={on ? sort!.dir : ''} onClick={() => onSort(name)}>
        {label}<span className="adm-sort-arrow" aria-hidden="true">{on ? (sort!.dir === 'asc' ? '↑' : '↓') : '↕'}</span>
      </button>
    </th>
  )
}
