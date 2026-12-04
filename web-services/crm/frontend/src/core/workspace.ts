// The workspace the cabinet works in. Every call to /api/crm sends its id in the header `X-Workspace` (src/core/api.ts); the server answers 404 `Workspace not found` for a workspace
// that is not the person's and 409 `Create a workspace first` when they have none. The choice is kept in localStorage (`crm.workspace`, `crm.demo.workspace` in the demo);
// switching drops every cached read so no screen shows the data of the previous workspace for a moment.
import { useQueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { Workspace } from '../../shared/schemas'
import { storageKey } from './demo'
import { useCrm } from './crm'

const KEY = storageKey('workspace')
const subs = new Set<() => void>()

export function getWorkspaceId(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function setWorkspaceId(id: string | null) {
  try {
    if (id) localStorage.setItem(KEY, id)
    else localStorage.removeItem(KEY)
  } catch {
    /* storage blocked: the server falls back to the first workspace */
  }
  subs.forEach((f) => f())
}

export const useWorkspaceId = () => useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), getWorkspaceId)

/** The workspaces of the person (GET /api/crm/workspaces). The list is asked without a workspace header issue: it is not scoped. */
export const useWorkspaces = () => useCrm<Workspace[]>('/workspaces')

/** The current workspace: the stored one when it is still in the list, else the first one (and it is stored). */
export function useCurrentWorkspace(): { workspace: Workspace | null; workspaces: Workspace[]; pending: boolean; error: unknown } {
  const list = useWorkspaces()
  const id = useWorkspaceId()
  const workspaces = list.data ?? []
  const workspace = workspaces.find((p) => p.id === id) ?? workspaces[0] ?? null
  if (workspace && workspace.id !== id) queueMicrotask(() => setWorkspaceId(workspace.id))
  return { workspace, workspaces, pending: list.isPending, error: list.error }
}

/** Switches the workspace: stores it and drops every cached read. */
export function useSwitchWorkspace() {
  const qc = useQueryClient()
  return (id: string) => {
    setWorkspaceId(id)
    qc.removeQueries({ predicate: (q) => q.queryKey[0] === 'crm' && q.queryKey[1] !== '/workspaces' })
    void qc.invalidateQueries({ queryKey: ['crm'] })
  }
}

/** May the person manage the workspace (owner or admin). */
export const canManage = (p: Workspace | null) => p?.role === 'owner' || p?.role === 'admin'
