// The pages of the Storybook: the real app on the demo data of the in-page backend (server/: Hono + the seed, the same one `?api=proto` uses). It answers /api in
// the page (mocks/fallback: fetch is routed to it, no service worker), the story signs in as a person of the seed and mounts the app's own routes (routeTree.gen)
// at the address of the page. Nothing leaves the browser; the Storybook keeps its own storage (crm.storybook.*, src/core/demo.ts), so it never touches a session
// of the app on the same host.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { getToken, setToken } from '../../core/api'
import { routeTree } from '../../routeTree.gen'
import { DEMO, ADMIN } from '../../../server/db/seed'

/** Who a page story is signed in as: the owner of the demo workspace, the administrator, or nobody (the sign-in pages). */
export type As = 'user' | 'admin' | null

let backend: Promise<void> | null = null
/** Starts the in-page backend once per page of the Storybook. */
function startBackend(): Promise<void> {
  backend ??= (async () => {
    const { loadOrSeed } = await import('../../../server/persist')
    const { installFetchFallback } = await import('../../../mocks/fallback')
    loadOrSeed()
    installFetchFallback()
  })()
  return backend
}

async function signIn(as: As): Promise<void> {
  if (!as) return setToken(null)
  const who = as === 'admin' ? ADMIN : DEMO
  const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: who.email, password: who.password }) })
  const j = (await r.json()) as { token?: string }
  setToken(j.token ?? null)
}

/** The first `id` in an answer of /api/crm (or of `/api/...` when `path` starts with `/api/`): a list, or `{ items }` / `{ rows }` / `{ data }`, for the pages of one record. */
export async function firstId(path: string): Promise<string> {
  const r = await fetch(path.startsWith('/api/') ? path : '/api/crm' + path, { headers: { authorization: `Bearer ${getToken() ?? ''}` } })
  if (!r.ok) return ''
  const j = (await r.json()) as unknown
  const list = (Array.isArray(j) ? j : ((j as Record<string, unknown>).items ?? (j as Record<string, unknown>).rows ?? (j as Record<string, unknown>).data ?? [])) as { id?: string }[]
  return list.find((x) => x?.id)?.id ?? ''
}

/** A page of the app: `path` is its address, or a function that finds it once the backend runs (the page of one record). */
export function AppPage({ path, as = 'user' }: { path: string | (() => Promise<string>); as?: As }) {
  const [at, setAt] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      await startBackend()
      await signIn(as)
      const p = typeof path === 'string' ? path : await path()
      if (live) setAt(p)
    })()
    return () => {
      live = false
    }
  }, [path, as])
  if (!at) return <p className="app-status" style={{ padding: 24 }}>Starting the demo backend…</p>
  return <Mounted path={at} />
}

function Mounted({ path }: { path: string }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }))
  const [router] = useState(() => createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) }))
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
