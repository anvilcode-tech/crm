// The picker of the permissions of a role: ALL permissions of the catalog as a MATRIX: a block per module (its name and the switch "All of the module"), a row per model and a
// column per action (all, list, create, edit, remove, activate, then the other actions), so the checkboxes of one action stand in one column; a cell of an action the model does not
// have is empty. It uses the whole width of the form and has no scroll of its own. `value` is the list of permission ids. A permission the person who edits cannot hand out (`canGrant`) is shown but cannot be changed.
import { tr } from '../host.ts'
import type { PermissionRef } from '../api.ts'
import { Checkbox } from '../ui/forms.tsx'

interface Group { module: string; models: { model: string; items: PermissionRef[] }[] }

/** The permissions grouped by module, then by model (both sorted; the actions in the order list, create, edit, remove, activate, then the others). */
export function groupPermissions(perms: PermissionRef[]): Group[] {
  const modules = new Map<string, Map<string, PermissionRef[]>>()
  for (const p of [...perms].sort((a, b) => a.module.localeCompare(b.module) || a.model.localeCompare(b.model))) {
    const models = modules.get(p.module) ?? new Map<string, PermissionRef[]>()
    models.set(p.model, [...(models.get(p.model) ?? []), p])
    modules.set(p.module, models)
  }
  const order = (a: string) => { const i = ACTION_ORDER.indexOf(a); return i < 0 ? ACTION_ORDER.length : i }
  return [...modules].map(([module, models]) => ({ module, models: [...models].map(([model, items]) => ({ model, items: [...items].sort((a, b) => order(a.action) - order(b.action) || a.action.localeCompare(b.action)) })) }))
}
const ACTION_ORDER = ['list', 'create', 'edit', 'remove', 'activate']

export function PermissionPicker({ permissions, value, onChange, disabled, canGrant }: { permissions: PermissionRef[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean; canGrant?: (p: PermissionRef) => boolean }) {
  const set = (ids: string[], on: boolean) => onChange(on ? [...new Set([...value, ...ids])] : value.filter((x) => !ids.includes(x)))
  const free = (p: PermissionRef) => !disabled && (!canGrant || canGrant(p))
  const allOn = (items: PermissionRef[]) => items.every((p) => value.includes(p.id))
  const someOn = (items: PermissionRef[]) => items.some((p) => value.includes(p.id))
  if (!permissions.length) return <p className="adm-muted">{tr('No permissions yet.')}</p>
  // the columns: every action of the catalog, the usual ones first
  const order = (a: string) => { const i = ACTION_ORDER.indexOf(a); return i < 0 ? ACTION_ORDER.length : i }
  const actions = [...new Set(permissions.map((p) => p.action))].sort((a, b) => order(a) - order(b) || a.localeCompare(b))
  const cell = (checked: boolean, onToggle: (on: boolean) => void, off: boolean, label: string, testid: string, partly = false) => (
    <div className="adm-perm-cell">
      <input className="ui-checkbox-input" type="checkbox" aria-label={label} title={label} checked={checked} ref={(el) => { if (el) el.indeterminate = partly && !checked }} disabled={off} data-testid={testid} onChange={(e) => onToggle(e.target.checked)} />
    </div>
  )
  return (
    <div className="adm-perm-picker" style={{ ['--perm-cols' as string]: actions.length + 1 }} data-testid="adm-perm-picker">
      <div className="adm-perm-row adm-perm-head" aria-hidden="true">
        <span />
        <span>{tr('all')}</span>
        {actions.map((a) => <span key={a} data-action={a}>{a}</span>)}
      </div>
      {groupPermissions(permissions).map((g) => {
        const all = g.models.flatMap((m) => m.items)
        return (
          <section key={g.module} className="adm-perm-module" data-module={g.module}>
            <header>
              <span>{g.module}</span>
              <Checkbox label={tr('All of the module')} checked={allOn(all)} indeterminate={someOn(all)} disabled={all.every((p) => !free(p))} data-testid={`adm-perm-all-${g.module}`} onChange={(on) => set(all.filter(free).map((p) => p.id), on)} />
            </header>
            {g.models.map((m) => (
              <div key={m.model} className="adm-perm-row adm-perm-model" data-model={`${g.module}.${m.model}`}>
                <strong>{m.model}</strong>
                {cell(allOn(m.items), (on) => set(m.items.filter(free).map((p) => p.id), on), m.items.every((p) => !free(p)), `${m.model}: ${tr('all')}`, `adm-perm-all-${g.module}.${m.model}`, someOn(m.items))}
                {actions.map((a) => {
                  const p = m.items.find((x) => x.action === a)
                  return p ? <span key={a} className="adm-perm-slot">{cell(value.includes(p.id), (on) => set([p.id], on), !free(p), `${m.model}: ${a}`, `adm-perm-${p.name}`)}</span> : <span key={a} className="adm-perm-slot" />
                })}
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
