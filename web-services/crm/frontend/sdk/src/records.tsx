/**
 * The record registry in the UI. A module links to a record of another module as `{ kind, id }` (`contacts.company`, `agency.project`, ...) and never
 * stores its name: `<RecordLink>` shows the current name and opens the record, `<RecordPicker>` finds one. The kinds come from the backend modules
 * (`Module::record_kinds`), served by the core at `/api/records/{kinds,search,resolve}`.
 *
 * The names of all the `<RecordLink>`s drawn in one render are fetched in a single `/records/resolve` request.
 */
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { api, getWorkspaceId } from './api.ts'
import { useShell } from './context.ts'
import { tr } from './i18n.ts'

export interface RecordKindInfo {
  kind: string
  label: string
  plural: string
  /** the page of a record, `{id}` replaced */
  route: string
  permission: string
}

/** A link to a record: the two fields a linking table keeps. */
export interface RecordRefValue {
  kind: string
  id: string
}

export interface ResolvedRecord extends RecordRefValue {
  title?: string
  subtitle?: string
  /** `module`: its module is not in this build; `forbidden`: the person may not see it; `deleted`: it is gone */
  missing?: 'module' | 'forbidden' | 'deleted'
}

/** The kinds of records the person may see in this workspace. */
export function useRecordKinds() {
  const { workspace } = useShell()
  return useQuery({ queryKey: ['records', 'kinds', workspace.id], queryFn: () => api<RecordKindInfo[]>('/records/kinds'), staleTime: 5 * 60_000 })
}

/** The page of a record: `{ to, search }` for the router's `<Link>` and `navigate`. */
export function recordTarget(kind: RecordKindInfo, id: string): { to: string; search?: Record<string, string> } {
  const [path, query] = kind.route.replace('{id}', encodeURIComponent(id)).split('?', 2)
  return query ? { to: path, search: Object.fromEntries(new URLSearchParams(query)) } : { to: path }
}

// one /records/resolve request for every ref asked for in the same tick
let pending = new Map<string, { resolve: (r: ResolvedRecord) => void; reject: (e: unknown) => void }[]>()
let timer: ReturnType<typeof setTimeout> | null = null

function flush() {
  const batch = pending
  pending = new Map()
  timer = null
  const refs = [...batch.keys()]
  for (let i = 0; i < refs.length; i += 200) {
    const part = refs.slice(i, i + 200)
    api<ResolvedRecord[]>(`/records/resolve?refs=${encodeURIComponent(part.join(','))}`).then(
      (rows) => {
        for (const ref of part) {
          const [kind, id] = splitRef(ref)
          const row = rows.find((r) => r.kind === kind && r.id === id) ?? { kind, id, missing: 'deleted' as const }
          for (const w of batch.get(ref) ?? []) w.resolve(row)
        }
      },
      (e: unknown) => {
        for (const ref of part) for (const w of batch.get(ref) ?? []) w.reject(e)
      },
    )
  }
}

function splitRef(ref: string): [string, string] {
  const at = ref.lastIndexOf(':')
  return [ref.slice(0, at), ref.slice(at + 1)]
}

function resolveRecord(kind: string, id: string): Promise<ResolvedRecord> {
  return new Promise((resolve, reject) => {
    const ref = `${kind}:${id}`
    pending.set(ref, [...(pending.get(ref) ?? []), { resolve, reject }])
    timer ??= setTimeout(flush, 0)
  })
}

/** The current name of a record (batched with every other record asked for in the same render). */
export function useRecord(ref: RecordRefValue | null | undefined) {
  const ws = getWorkspaceId()
  return useQuery({
    queryKey: ['records', 'one', ws, ref?.kind, ref?.id],
    queryFn: () => resolveRecord(ref!.kind, ref!.id),
    enabled: Boolean(ref?.kind && ref.id),
    staleTime: 60_000,
  })
}

/**
 * A linked record: its kind and current name, a link to its page. A record of a module that is not installed, one the person may not see and a deleted one
 * show as plain text and say so.
 */
export function RecordLink({ kind, id, showKind = true, className }: RecordRefValue & { showKind?: boolean; className?: string }) {
  const kinds = useRecordKinds()
  const rec = useRecord({ kind, id })
  const k = kinds.data?.find((x) => x.kind === kind)
  const label = k ? tr(k.label) : null
  const cls = ['ac-record', className].filter(Boolean).join(' ')
  if (rec.isPending) return <span className={`${cls} ac-muted`}>…</span>
  const r = rec.data
  if (!r || r.missing || !k) {
    const why = !r || r.missing === 'deleted' ? tr('Deleted record') : r.missing === 'forbidden' ? tr('A record you cannot see') : tr('A record of a module that is not installed')
    return (
      <span className={`${cls} ac-muted`} data-record={`${kind}:${id}`} data-missing={r?.missing ?? 'deleted'}>
        {why}
      </span>
    )
  }
  return (
    <span className={cls} data-record={`${kind}:${id}`}>
      {showKind && label && <span className="ac-record-kind">{label}</span>}
      <Link {...recordTarget(k, id)} onClick={(e) => e.stopPropagation()}>
        {r.title}
      </Link>
    </span>
  )
}

/**
 * Finds a record of the given kinds (all the kinds the person may see without `kinds`, less `exclude`) by its name. Shows the chosen record with a button to
 * clear it.
 */
export function RecordPicker({
  value,
  onChange,
  kinds,
  exclude,
  placeholder,
  testid = 'record-picker',
}: {
  value: RecordRefValue | null
  /** the second argument: the record as the search found it (its title, to prefill a form) */
  onChange: (v: RecordRefValue | null, found?: ResolvedRecord) => void
  kinds?: string[]
  exclude?: string[]
  placeholder?: string
  testid?: string
}) {
  const all = useRecordKinds()
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const { workspace } = useShell()
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 200)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  const wanted = (kinds ?? (exclude ? (all.data ?? []).map((k) => k.kind).filter((k) => !exclude.includes(k)) : [])).join(',')
  const found = useQuery({
    queryKey: ['records', 'search', workspace.id, wanted, debounced],
    queryFn: () => api<ResolvedRecord[]>(`/records/search?${new URLSearchParams({ q: debounced, kinds: wanted }).toString()}`),
    enabled: open && (!exclude || all.isSuccess),
    staleTime: 10_000,
  })
  const labelOf = (kind: string) => {
    const k = all.data?.find((x) => x.kind === kind)
    return k ? tr(k.label) : kind
  }
  if (value) {
    return (
      <div className="ac-record-picker ac-record-picked" data-testid={testid}>
        <RecordLink kind={value.kind} id={value.id} />
        <button type="button" className="ac-record-clear" onClick={() => onChange(null)} aria-label={tr('Remove the link')} data-testid={`${testid}-clear`}>
          ×
        </button>
      </div>
    )
  }
  const rows = found.data ?? []
  const pick = (r: ResolvedRecord) => {
    onChange({ kind: r.kind, id: r.id }, r)
    setQ('')
    setOpen(false)
  }
  return (
    <div className="ac-record-picker" ref={box} data-testid={testid}>
      <input
        className="ui-input"
        value={q}
        placeholder={placeholder ?? tr('Find a record')}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
          if (e.key === 'Enter' && open && rows[0]) {
            e.preventDefault()
            pick(rows[0])
          }
        }}
        aria-label={placeholder ?? tr('Find a record')}
        data-testid={`${testid}-input`}
      />
      {open && (
        <ul className="ac-record-options" role="listbox">
          {found.isPending ? (
            <li className="ac-muted">…</li>
          ) : rows.length === 0 ? (
            <li className="ac-muted">{tr('Nothing found.')}</li>
          ) : (
            rows.map((r) => (
              <li key={`${r.kind}:${r.id}`} role="option" aria-selected={false}>
                <button type="button" onClick={() => pick(r)} data-record={`${r.kind}:${r.id}`}>
                  <span className="ac-record-kind">{labelOf(r.kind)}</span>
                  <span className="ac-record-title">{r.title}</span>
                  {r.subtitle && <span className="ac-muted">{r.subtitle}</span>}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
