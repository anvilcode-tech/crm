import { Empty, Page, tr, useShell } from '@anvilcrm/web-sdk'

import { useActiveModules } from './modules-context.ts'

/** The widgets of every active module that the role may see. */
export function Dashboard() {
  const shell = useShell()
  const widgets = useActiveModules(shell.backendModules).flatMap((m) =>
    (m.widgets ?? []).filter((w) => !w.permission || shell.workspace.permissions.includes(w.permission)).map((w) => ({ key: `${m.id}:${w.id}`, Component: w.component })),
  )
  return (
    <Page title={shell.workspace.name}>
      {widgets.length === 0 ? (
        <Empty>{tr('No module of this build has a dashboard widget.')}</Empty>
      ) : (
        <div className="ac-grid">
          {widgets.map(({ key, Component }) => (
            <Component key={key} />
          ))}
        </div>
      )}
    </Page>
  )
}
