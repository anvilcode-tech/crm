/**
 * The client of the AnvilCRM API (`/api`): the session (the bearer token kept in the page, the cookie too), the current workspace in `X-Workspace`, errors as
 * {@link ApiError}. The cabinet and the admin (/app/admin) share the one session: signing in at /app/login opens the admin too.
 */

const WORKSPACE_KEY = 'anvilcrm.workspace'
const TOKEN_KEY = 'anvilcrm.token'

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

let workspaceId: string | null = storage()?.getItem(WORKSPACE_KEY) ?? null

export function getWorkspaceId(): string | null {
  return workspaceId
}

/** The workspace every request is made in; `null` = the person's first one. */
export function setWorkspaceId(id: string | null): void {
  workspaceId = id
  try {
    if (id) storage()?.setItem(WORKSPACE_KEY, id)
    else storage()?.removeItem(WORKSPACE_KEY)
  } catch {
    // private mode: the choice lives until the page is closed
  }
}

let token: string | null = storage()?.getItem(TOKEN_KEY) ?? null

/** The token of the session (null when signed out). */
export function getToken(): string | null {
  return token
}

/** Keeps the token of a new session (the answer of a sign-in) or drops it (`null`, a sign-out). */
export function setToken(next: string | null): void {
  token = next
  try {
    if (next) storage()?.setItem(TOKEN_KEY, next)
    else storage()?.removeItem(TOKEN_KEY)
  } catch {
    // private mode: the token lives until the page is closed
  }
}

/** An error answered by the API: `status`, the English `message` of `{ "error": ... }` and that body. */
export class ApiError extends Error {
  status: number
  body: { error?: unknown }
  constructor(status: number, message: string, body: { error?: unknown } = { error: message }) {
    super(message)
    this.status = status
    this.body = body
  }
}

export interface ApiOptions {
  method?: string
  body?: unknown
  /** query parameters; `undefined` and `null` values are left out */
  query?: object
}

async function request(path: string, opts: ApiOptions): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (workspaceId) headers['X-Workspace'] = workspaceId
  if (token) headers.Authorization = `Bearer ${token}`
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null) params.set(k, String(v))
  const qs = params.size ? `?${params}` : ''
  const res = await fetch(`/api${path}${qs}`, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    credentials: 'include',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  })
  if (!res.ok) {
    let message = res.statusText || 'Request failed'
    let body: { error?: unknown } = {}
    try {
      body = (await res.json()) as { error?: unknown }
      if (typeof body.error === 'string') message = body.error
    } catch {
      // not JSON
    }
    throw new ApiError(res.status, message, body)
  }
  return res
}

/** A JSON call: `api<Contact[]>('/contacts')`, `api('/contacts', { body: {...} })`. A 204 answers `undefined`. */
export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const res = await request(path, opts)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** A binary answer (a PDF, a CSV). */
export async function apiBlob(path: string, opts: ApiOptions = {}): Promise<Blob> {
  return (await request(path, opts)).blob()
}

/** Saves a blob as a file in the browser. */
export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
