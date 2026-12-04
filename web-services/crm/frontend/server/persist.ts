// Keeps the in-memory store across a page reload: a JSON snapshot in localStorage (browser only; in node every call is a no-op).
import { seed } from './db/seed'
import { restore, snapshot } from './db/store'
import { storageKey } from '../src/core/demo'

const KEY = storageKey('store.v1') // the demo keeps its own data (`crm.demo.store.v1`)
const TOKEN_KEY = storageKey('token')
// The shape of the saved data. Raise it whenever a table or a field of a row changes: a snapshot of an older shape is thrown away and the demo
// data is made again (restoring it would break the routes, which expect the new fields).
const VERSION = 7 // 1: the first CRM store (leads, contacts, accounts, tasks, catalog, quotes, support, automation, team hub); 2: organizations, projects, members, invitations,
// every CRM row has a project_id, accounts became customers, sellers, orders and finance entries; 3: projects renamed to workspaces (`workspace_id`, CRM-9); 4: departments, positions and the people fields of a member (CRM-10); 5: the people of the cast; 6: projects and their roadmaps; 7: the automation that runs, integrations, the phone, owner, source and note of a lead

const hasStorage = () => typeof localStorage !== 'undefined'

// Nothing is written before the store has been restored or seeded: a page that goes away at that moment would otherwise save an empty store over the data.
let loaded = false

export function loadOrSeed(): void {
  try {
    const raw = hasStorage() ? localStorage.getItem(KEY) : null
    if (raw) {
      const saved = JSON.parse(raw)
      if (saved.v === VERSION) {
        restore(saved)
        loaded = true
        return
      }
    }
  } catch {
    /* a broken snapshot: start over */
  }
  // The sessions are made again with the data, so a token saved with the old data is dead: drop it, or the app opens "signed in" and hangs on "Loading..."
  try {
    if (hasStorage()) localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* no storage */
  }
  seed()
  loaded = true
  save()
}

let timer: ReturnType<typeof setTimeout> | undefined
function write(): void {
  if (!loaded || !hasStorage()) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, ...snapshot() }))
  } catch {
    /* quota: the prototype keeps working from memory */
  }
}
export function save(): void {
  clearTimeout(timer)
  if (hasStorage()) timer = setTimeout(write, 150)
}
// a reload or a navigation right after a write must not lose it: save at once when the page goes away
if (typeof window !== 'undefined') window.addEventListener('pagehide', write)

export function dropSnapshot(): void {
  try {
    if (hasStorage()) localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}
