/**
 * The named places of a record page. A record page (a company, a project, a person) draws `RecordView` around its own content and `RecordActions` in its
 * header; the active modules fill them through `extends` of `defineModule` (tasks: a Tasks tab on every record; invoices: an Invoices tab, a balance card and
 * a New invoice button on customers). The page never imports those modules.
 */
import { type ReactNode, useState } from 'react'

import { useShell } from './context.ts'
import { tr } from './i18n.ts'
import type { Extension, ExtensionPlace, KindFilter } from './module.ts'

type Placed<P extends ExtensionPlace> = Extract<Extension, { place: P }> & { module: string }

function matches(kinds: KindFilter, module: string, kind: string): boolean {
  return kinds === '*' ? !kind.startsWith(`${module}.`) : kinds.includes(kind)
}

/** The place-fillers of one place for one kind of record that the person may see. */
export function useExtensions<P extends ExtensionPlace>(place: P, kind: string): Placed<P>[] {
  const { extensions, workspace } = useShell()
  return extensions.filter(
    (e): e is Placed<P> => e.place === place && matches(e.kinds, e.module, kind) && (!e.permission || workspace.permissions.includes(e.permission)),
  )
}

/** The buttons other modules add to the header of a record page. */
export function RecordActions({ kind, id }: { kind: string; id: string }) {
  const actions = useExtensions('record.actions', kind)
  return (
    <>
      {actions.map((a) => (
        <a.component key={`${a.module}.${a.id}`} kind={kind} id={id} />
      ))}
    </>
  )
}

const tabOfUrl = () => new URLSearchParams(window.location.search).get('tab') ?? ''

/**
 * The body of a record page: the page's own content (`children`, the first tab, `label` default "Details") with the sidebar cards of other modules beside it,
 * and a tab per `record.tabs` filler. The open tab is kept in the address (`?tab=tasks.tasks`), so a reload or a link opens it again.
 */
export function RecordView({ kind, id, label, children }: { kind: string; id: string; label?: string; children: ReactNode }) {
  const tabs = useExtensions('record.tabs', kind)
  const cards = useExtensions('record.sidebar', kind)
  const [tab, setTab] = useState(tabOfUrl)
  const open = tabs.find((t) => `${t.module}.${t.id}` === tab)
  const choose = (key: string) => {
    setTab(key)
    const url = new URL(window.location.href)
    if (key) url.searchParams.set('tab', key)
    else url.searchParams.delete('tab')
    window.history.replaceState(window.history.state, '', url)
  }
  const main = cards.length ? (
    <div className="ac-record-view">
      <div className="ac-record-main">{children}</div>
      <aside className="ac-record-side" data-testid="record-sidebar">
        {cards.map((c) => (
          <c.component key={`${c.module}.${c.id}`} kind={kind} id={id} />
        ))}
      </aside>
    </div>
  ) : (
    children
  )
  if (tabs.length === 0) return <>{main}</>
  return (
    <>
      <div className="ui-tabs-list ac-tabs" role="tablist" data-testid="record-tabs">
        <button type="button" role="tab" aria-selected={!open} className="ui-tabs-trigger" onClick={() => choose('')} data-testid="record-tab-main">
          {label ?? tr('Details')}
        </button>
        {tabs.map((t) => {
          const key = `${t.module}.${t.id}`
          return (
            <button key={key} type="button" role="tab" aria-selected={open === t} className="ui-tabs-trigger" onClick={() => choose(key)} data-testid={`record-tab-${key}`}>
              {tr(t.label)}
            </button>
          )
        })}
      </div>
      {open ? <open.component kind={kind} id={id} /> : main}
    </>
  )
}
