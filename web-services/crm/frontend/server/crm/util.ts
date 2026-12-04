// Helpers of the CRM routes: the error answers, the body validator, the text checks the legacy services shared.
import { zValidator } from '@hono/zod-validator'
import type { Context } from 'hono'
import type { ZodType } from 'zod'
import type { Env } from '../app'
import { handleOf } from '../db/repo'
import type { UserRow } from '../db/store'

export type C = Context<Env>
export const me = (c: C): UserRow => c.var.user!

/** An English text as the error of the answer (the client translates it). */
export const fail = (c: C, status: 400 | 403 | 404 | 409 | 422, error: string) => c.json({ error }, status)
export const notFound = (c: C, what: string) => fail(c, 404, `${what} not found`)
export const unreadable = (c: C) => fail(c, 422, 'invalid body')
/** A body that cannot be read (garbage, a missing key, a wrong type) is a 422 `invalid body`, like the loco backend. */
export const body = <T extends ZodType>(schema: T) => zValidator('json', schema, (r, c) => (r.success ? undefined : c.json({ error: 'invalid body' }, 422)))

export const trim = (s: string | null | undefined) => (s ?? '').trim()
/** The trimmed text, or null when it is empty or missing. */
export const orNull = (s: string | null | undefined) => {
  const v = trim(s)
  return v ? v : null
}
/** The length in characters and in UTF-8 bytes (the legacy services used both). */
export const chars = (s: string) => [...s].length
export const bytes = (s: string) => new TextEncoder().encode(s).length

/** The strict address check of the contacts (`is_valid_email` of the legacy directory service). */
export function validEmail(email: string): boolean {
  const at = email.indexOf('@')
  if (at < 0) return false
  const local = email.slice(0, at)
  const domain = email.slice(at + 1)
  if (!local || local.length > 64 || domain.length > 253 || domain.includes('@') || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false
  if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return false
  const labels = domain.split('.')
  return labels.length >= 2 && labels.every((l) => l.length > 0 && l.length <= 63 && !l.startsWith('-') && !l.endsWith('-') && /^[A-Za-z0-9-]+$/.test(l))
}

/** The loose check of the leads and the quotes (`@` somewhere inside). */
export const looseEmail = (email: string) => email.includes('@') && !email.startsWith('@') && !email.endsWith('@')
/** The check of a quote's customer address (`valid_email` of the legacy documents service). */
export function quoteEmail(email: string): boolean {
  const parts = email.split('@')
  return parts.length === 2 && !!parts[0] && parts[1]!.includes('.') && !parts[1]!.startsWith('.') && !parts[1]!.endsWith('.')
}

/** YYYY-MM-DD that is a real date. */
export const isYmd = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v

/** An id the way the legacy services made them: a random UUID, here only for the quote numbers. */
export const uuid = () => globalThis.crypto.randomUUID()
export const handle = (c: C) => handleOf(me(c))
export const nowIso = () => new Date().toISOString()
export const nowSeconds = () => Math.floor(Date.now() / 1000)
export const isUint = (n: number) => Number.isInteger(n) && n >= 0
