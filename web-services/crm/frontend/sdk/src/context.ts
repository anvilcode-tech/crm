import { createContext, useContext } from 'react'

import type { Extension } from './module.ts'

export interface Me {
  id: string
  email: string
  name: string
  is_admin: boolean
}

export interface WorkspaceRef {
  id: string
  name: string
  role: 'owner' | 'admin' | 'member'
}

export interface CurrentWorkspace extends WorkspaceRef {
  permissions: string[]
}

/** What the shell knows, for every page and widget of a module. */
export interface Shell {
  user: Me
  workspaces: WorkspaceRef[]
  workspace: CurrentWorkspace
  /** whether the person opens the admin of the installation (/app/admin): the role `admin` or any permission of the admin */
  canAdmin: boolean
  /** ids of the backend modules of this build (`/api/modules`) */
  backendModules: string[]
  /** the place-fillers of the active modules, each with the id of its module */
  extensions: (Extension & { module: string })[]
  switchWorkspace: (id: string) => void
}

export const ShellContext = createContext<Shell | null>(null)

export function useShell(): Shell {
  const shell = useContext(ShellContext)
  if (!shell) throw new Error('useShell() outside the cabinet')
  return shell
}

/** Whether the role of the person in the current workspace has the permission (hide what they may not do; the API checks it anyway). */
export function useCan(permission: string): boolean {
  return useShell().workspace.permissions.includes(permission)
}

