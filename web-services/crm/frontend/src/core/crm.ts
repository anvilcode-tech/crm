// The calls of the cabinet to /api/crm: reads are queries under the key ['crm', path, query], every write refreshes all of them (the data is one shared workspace,
// a change can show up on several screens: a lead on the pipeline, the overview and the analytics).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from './api'
import { tr } from './i18n'
import { toastFail, toastOk } from '../components/ui/toast'

export const crm = <T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, query?: object) => api<T>(method, `/crm${path}`, { from: 'screen', body, query })

/** A read of `/api/crm<path>`; `query` goes into the address. */
export function useCrm<T>(path: string, query?: object, opts: { enabled?: boolean; keepPrevious?: boolean; refetchInterval?: number } = {}) {
  return useQuery({
    queryKey: ['crm', path, query ?? null],
    queryFn: () => crm<T>('GET', path, undefined, query),
    enabled: opts.enabled,
    refetchInterval: opts.refetchInterval,
    placeholderData: opts.keepPrevious ? (prev) => prev : undefined,
  })
}

/** The English text of a failed call (the server's `{ error }`), shown through tr() by the caller. */
export const errorText = (e: unknown): string => (e instanceof ApiError ? (e.body.error ?? `HTTP ${e.status}`) : e instanceof Error ? e.message : String(e))

/**
 * A write: runs `fn`, then refreshes the data and says so (`ok` is an English text for the toast, or a function of the answer). A failure is a toast with the server's message,
 * unless `quiet` (the form shows it itself through `error`).
 */
export function useAct<A, R = unknown>(fn: (a: A) => Promise<R>, o: { ok?: string | ((r: R) => string); fail?: string; done?: (r: R, a: A) => void; quiet?: boolean } = {}) {
  const qc = useQueryClient()
  const m = useMutation({
    mutationFn: fn,
    onSuccess: async (r, a) => {
      await qc.invalidateQueries({ queryKey: ['crm'] })
      if (o.ok) toastOk(typeof o.ok === 'function' ? o.ok(r) : o.ok)
      o.done?.(r, a)
    },
    onError: (e) => {
      if (!o.quiet) toastFail(o.fail ?? 'Something went wrong', e)
    },
  })
  return { run: m.mutate, runAsync: m.mutateAsync, pending: m.isPending, error: m.error ? tr(errorText(m.error)) : null, reset: m.reset }
}

/** `Me`: the person of the session (GET /api/crm/me). */
export type { Me } from '../../shared/schemas'
