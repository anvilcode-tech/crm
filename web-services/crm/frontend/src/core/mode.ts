// Where /api is answered. The app code never cares: it only calls fetch('/api/...').
//   proto  - MSW hands every /api call to the Hono app (server/) with an in-memory store, inside the page: new features and fast prototypes.
//   stage  - nothing is intercepted, traefik sends /api and /ws to the loco + postgres backend: stabilizing a feature.
//   (production build: always stage, the in-page backend is not even bundled; VITE_PROTO_BUILD=1 builds a shareable prototype)
export type ApiMode = 'proto' | 'stage'

const KEY = 'crm.api-mode'

export { isDemo, isStorybook, leaveDemo, storageKey } from './demo'
import { isDemo, isStorybook, storageKey } from './demo'
const isMode = (v: unknown): v is ApiMode => v === 'proto' || v === 'stage'

/** Can this build contain the in-page backend at all? A constant, so a production build drops `server/` and `mocks/`. */
export const PROTO_AVAILABLE = import.meta.env.DEV || import.meta.env.VITE_PROTO_BUILD === '1'

export function apiMode(): ApiMode {
  if (!PROTO_AVAILABLE) return 'stage'
  if (isDemo()) return 'proto' // the demo is always the in-page backend, and does not change the mode of the tab
  if (isStorybook()) return 'proto' // so are the pages of the Storybook
  try {
    const fromUrl = new URLSearchParams(location.search).get('api') // ?api=proto | ?api=stage, remembered
    if (isMode(fromUrl)) localStorage.setItem(KEY, fromUrl)
    const saved = localStorage.getItem(KEY)
    if (isMode(saved)) return saved
  } catch {
    /* storage blocked: the default below */
  }
  const fromEnv = import.meta.env.VITE_API_MODE
  return isMode(fromEnv) ? fromEnv : 'proto'
}

/** Switches the backend and reloads: the in-page store starts or stops, and the session token belongs to one backend only. */
export function switchApiMode(mode: ApiMode): void {
  try {
    localStorage.setItem(KEY, mode)
    localStorage.removeItem(storageKey('token'))
  } catch {
    /* ignore */
  }
  const url = new URL(location.href)
  url.searchParams.delete('api')
  location.href = url.toString()
}
