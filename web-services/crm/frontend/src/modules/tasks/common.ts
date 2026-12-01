// Labels and small helpers of the tasks screens (legacy: modules/tasks/mod.rs and list.rs).
import { tr } from '../../core/i18n'

export const PRIORITIES: [string, string][] = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]
export const STATUSES: [string, string][] = [['todo', 'To do'], ['in_progress', 'In progress'], ['done', 'Done']]

/** The English label of a value, in the current language; an unknown value is shown as it is. */
export const labelFor = (options: [string, string][], value: string) => {
  const hit = options.find(([v]) => v === value)
  return hit ? tr(hit[1]) : value
}

/** `TASK-` and the first four letters/digits of the id, upper case. */
export const taskCode = (id: string) => `TASK-${id.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase()}`

/** An optional text: trimmed, none when empty. */
export const nonEmpty = (v: string) => v.trim() || null
