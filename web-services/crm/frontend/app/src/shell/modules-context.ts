import type { AnvilModule } from '@anvilcrm/web-sdk'
import { createContext, useContext, useMemo } from 'react'

export const ModulesContext = createContext<AnvilModule[]>([])

/** The module UIs whose backend module is in the running build (the same array while the build is the same). */
export function useActiveModules(backendModules: string[]): AnvilModule[] {
  const all = useContext(ModulesContext)
  const key = backendModules.join(',')
  return useMemo(
    () =>
      all.filter((m) => {
        const backend = m.backend === undefined ? m.id : m.backend
        return backend === null || key.split(',').includes(backend)
      }),
    [all, key],
  )
}
