// The only way the app talks to the backend: plain fetch over HTTP.
// `from` names the spec node that makes the call; the debug panel draws the edge from it.
import { getLang } from './i18n'
import { storageKey } from './mode'
const TOKEN = storageKey('token') // `crm.token`, `crm.demo.token` in the demo

export const getToken = () => localStorage.getItem(TOKEN)
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN))

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: { error?: string; [k: string]: unknown },
  ) {
    super(body.error ?? `HTTP ${status}`)
  }
}

export async function api<T>(method: string, path: string, opts: { from: string; body?: unknown; query?: object }): Promise<T> {
  const url = new URL(`/api${path}`, location.origin)
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, String(x)))
    else if (v !== '' && v != null) url.searchParams.set(k, String(v))
  }
  // the language of the answer (the texts of the data): the server answers in it, English when it has no such text
  const headers: Record<string, string> = { 'x-lab-from': opts.from, 'accept-language': getLang() }
  const token = getToken()
  if (token) headers.authorization = `Bearer ${token}`
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(url, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, body)
  return body as T
}
