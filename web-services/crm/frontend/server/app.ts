// The backend of the prototype: the route table of the real service (web-services/crm/backend/src/controllers), the same rules (ported from the legacy service),
// the same English error texts (the client shows them through tr()). Plain TypeScript, no browser APIs.
import { zValidator } from '@hono/zod-validator'
import { Hono, type Context } from 'hono'
import { routePath } from 'hono/route'
import type { ZodType } from 'zod'
import { Forgot, LOCALES, Login, MIN_PASSWORD, RegisterBody, ResetBody, UpdatePreferences } from '../shared/schemas'
import { deviceLabel } from '@lab/admin-server'
import { admin } from './admin'
import { crm } from './crm'
import { hooks } from './crm/integrations'
import { createRepo, type Repo } from './db/repo'
import type { UserRow } from './db/store'
import type { Scope } from './crm/workspaces'
import { bus, sleep, type Ctx } from './debug/bus'
import { matchRules } from './debug/rules'
import { createMailer, MailError, type Mailer } from './mail'

type Step = <T>(name: string, fn: () => T | Promise<T>) => Promise<T>
/** `scope`: the workspace of a CRM data route and the person's role in it (server/crm/workspaces.ts); the `repo` of such a route sees only that workspace. */
export type Env = { Variables: { repo: Repo; mailer: Mailer; ctx: Ctx; step: Step; user: UserRow | null; scope: Scope | null } }
type C = Context<Env>

const SECRET = /"(password|passwordHash|passwordConfirm)":"[^"]*"/g
const clip = (s: string) => (s.length > 20_000 ? s.slice(0, 20_000) + '…' : s).replace(SECRET, '"$1":"***"')

export const app = new Hono<Env>().basePath('/api')

// 1. the trace middleware: context, network rules, one `route` event per request
app.use('*', async (c, next) => {
  const t0 = performance.now()
  const ctx: Ctx = { reqId: c.req.header('x-lab-id') ?? `srv${Math.random().toString(36).slice(2, 8)}`, cause: c.req.header('x-lab-cause') }
  c.set('ctx', ctx)
  c.set('repo', createRepo(ctx))
  c.set('mailer', createMailer(ctx))
  c.set('user', null)
  c.set('scope', null)
  const step: Step = async (name, fn) => {
    const s0 = performance.now()
    const out = await fn()
    bus.emit({ layer: 'server', kind: 'step', name, ...ctx, dur: Math.round(performance.now() - s0), status: 'ok' })
    return out
  }
  c.set('step', step)

  const path = new URL(c.req.url).pathname
  const reqText = ['POST', 'PUT', 'PATCH'].includes(c.req.method) ? clip(await c.req.raw.clone().text()) : ''
  const applied = path.startsWith('/api/_debug') ? [] : matchRules(c.req.method, path)
  for (const r of applied) if (r.delayMs) await sleep(r.delayMs)
  const failing = applied.find((r) => r.failStatus && Math.random() < r.failRate)

  if (failing) c.res = c.json({ error: 'injected_failure', rule: failing.id }, failing.failStatus as 500)
  else await next()

  if (path.startsWith('/api/_debug')) return
  const resText = clip(await c.res.clone().text())
  const pattern = routePath(c, -1)
  bus.emit({
    layer: 'server',
    kind: 'route',
    name: `${c.req.method} ${pattern === '/api/*' ? path : pattern}`,
    node: pattern === '/api/*' ? undefined : `route.${c.req.method} ${pattern}`,
    ...ctx,
    dur: Math.round(performance.now() - t0),
    status: c.res.status,
    data: { method: c.req.method, path, query: Object.fromEntries(new URL(c.req.url).searchParams), user: c.get('user')?.id ?? null, request: reqText, response: resText, injected: failing?.id ?? null, rules: applied.map((r) => r.id) },
  })
})

// 3. the session: the bearer token -> the user
app.use('*', async (c, next) => {
  const auth = c.req.header('authorization')
  if (auth?.startsWith('Bearer ')) {
    const repo = createRepo({ ...c.var.ctx, from: 'mw.session' })
    const session = await repo.getSession(auth.slice(7))
    if (session) c.set('user', await repo.getUser(session.userId))
  }
  await next()
})

/** zod failures of a body: 422 with the first message (axum answers a body it cannot read with 422 too). */
const body = <T extends ZodType>(schema: T) =>
  zValidator('json', schema, (r, c) => {
    if (!r.success) return c.json({ error: r.error.issues[0]?.message ?? 'invalid body', issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }, 422)
  })

// --- auth (the shared auth crate of the real service: /api/auth/*) ---------------------------------------------------------------------
const VERIFY_TTL = 24 * 3600_000
const RESET_TTL = 3600_000
const origin = (c: C) => new URL(c.req.url).origin
const hash = (step: Step, password: string) => step('hash password', async () => (await sleep(30), `h:${password}`))

// The shapes are loco's own (backend/src/controllers/auth.rs): register answers {} whatever the email, verify is a GET, login answers {token, pid, name, is_verified},
// a refused token is 401, an unconfirmed email is 403 `not_confirmed`.
/** The languages on offer (the real service: the operator's LOCALES): the language switch is shown when there is a choice. */
app.get('/locales', (c) => c.json({ locales: LOCALES }))

app.post('/auth/register', body(RegisterBody), async (c) => {
  const { name, email, password } = c.req.valid('json')
  const { repo, step } = c.var
  if (await repo.findUserByEmail(email.toLowerCase())) return c.json({}) // nobody learns who is registered
  const user = await repo.insertUser({ name, email: email.toLowerCase(), active: false, passwordHash: await hash(step, password) })
  return sendConfirm(c, user)
})

async function sendConfirm(c: C, user: UserRow) {
  const { repo, mailer } = c.var
  const token = await repo.insertToken(user.id, 'verify', VERIFY_TTL)
  const link = `${origin(c)}/app/verify?token=${token.id}`
  try {
    await mailer.send({ to: user.email, subject: 'Confirm your email', template: 'confirm', userId: user.id, text: `Hello ${user.name},\n\nConfirm your email: ${link}\n`, html: `<p>Hello ${user.name},</p><p><a href="${link}">Confirm your email</a></p>` })
    return c.json({})
  } catch (e) {
    if (!(e instanceof MailError)) throw e
    return c.json({ error: 'mail_failed', reason: e.code }, 502) // the account exists, the mail did not leave
  }
}

app.post('/auth/resend-verification-mail', body(Forgot), async (c) => {
  const user = await c.var.repo.findUserByEmail(c.req.valid('json').email.toLowerCase())
  if (!user || user.active) return c.json({}) // do not reveal which emails exist
  return sendConfirm(c, user)
})

/** A token of a given kind, or null (unknown, used, of another kind or past its time: all the same 401). */
async function checkToken(repo: Repo, id: string | undefined, kind: 'verify' | 'reset') {
  const row = id ? await repo.getToken(id) : null
  if (!row || row.kind !== kind || row.used || row.expiresAt < Date.now()) return null
  return row
}

app.get('/auth/verify/:token', async (c) => {
  const { repo } = c.var
  const row = await checkToken(repo, c.req.param('token'), 'verify')
  if (!row) return c.json({ error: 'unauthorized', description: 'invalid token' }, 401)
  await repo.useToken(row.id)
  await repo.activateUser(row.userId)
  return c.json({})
})

app.post('/auth/login', body(Login), async (c) => {
  const { email, password } = c.req.valid('json')
  const { repo, step } = c.var
  const user = await repo.findUserByEmail(email.toLowerCase())
  const ok = await step('check password', async () => (await sleep(20), !!user && user.passwordHash === `h:${password}`))
  if (!user || !ok) return c.json({ error: 'unauthorized', description: 'Invalid credentials!' }, 401)
  if (!user.active) return c.json({ error: 'not_confirmed', description: 'Confirm your email first' }, 403)
  const session = await repo.insertSession(user.id, c.req.header('x-lab-device') || deviceLabel(c.req.header('user-agent') ?? ''), c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? '')
  return c.json({ token: session.id, pid: String(user.id), name: user.name, is_verified: true })
})

app.post('/auth/logout', async (c) => {
  const auth = c.req.header('authorization')
  if (auth?.startsWith('Bearer ')) await c.var.repo.deleteSession(auth.slice(7))
  return c.json({})
})

// password recovery: ask (always the same answer), follow the link, set a new password
/** The forgot-password limit of the real service (services/rate.rs): 3 requests per address in an hour, unknown addresses counted too; the prototype has no client address. */
const FORGOT_PER_HOUR = 3
const forgotAsked = new Map<string, number[]>()

app.post('/auth/forgot', body(Forgot), async (c) => {
  const { repo, mailer } = c.var
  const email = c.req.valid('json').email.trim().toLowerCase()
  const since = Date.now() - 3600_000
  const recent = (forgotAsked.get(email) ?? []).filter((t) => t > since)
  if (recent.length >= FORGOT_PER_HOUR) return c.json({ error: 'too many attempts' }, 429, { 'retry-after': String(Math.max(1, Math.ceil((recent[0]! + 3600_000 - Date.now()) / 1000))) })
  forgotAsked.set(email, [...recent, Date.now()])
  const user = await repo.findUserByEmail(email)
  if (!user || !user.active) return c.json({}) // the same answer for an unknown email: nobody learns who is registered
  const token = await repo.insertToken(user.id, 'reset', RESET_TTL)
  const link = `${origin(c)}/app/reset?token=${token.id}`
  try {
    await mailer.send({ to: user.email, subject: 'Reset your password', template: 'reset', userId: user.id, text: `Reset your password: ${link}\n\nThe link works for one hour. If it was not you, ignore this letter.\n`, html: `<p><a href="${link}">Reset your password</a></p>` })
  } catch (e) {
    if (!(e instanceof MailError)) throw e
  }
  return c.json({})
})

app.post('/auth/reset', body(ResetBody), async (c) => {
  const { repo, step } = c.var
  const { token, password } = c.req.valid('json')
  const row = await checkToken(repo, token, 'reset')
  if (!row) return c.json({ error: 'unauthorized', description: 'invalid token' }, 401)
  await repo.setPassword(row.userId, await hash(step, password))
  await repo.useToken(row.id)
  await repo.deleteSessionsOfUser(row.userId) // every session of the old password ends
  return c.json({})
})

app.post('/auth/logout-all', async (c) => {
  if (!c.var.user) return c.json({ error: 'unauthorized' }, 401)
  await c.var.repo.deleteSessionsOfUser(c.var.user.id)
  return c.body(null, 204)
})

/** The interface language of the account (the same route as teamfind and mobile-parts); `system` (detect automatically) clears it. */
app.put('/auth/preferences', body(UpdatePreferences), async (c) => {
  if (!c.var.user) return c.json({ error: 'unauthorized' }, 401)
  const { locale } = c.req.valid('json')
  await c.var.repo.setLocale(c.var.user.id, locale === 'system' ? null : locale)
  return c.json({ ok: true })
})


/** The signed-in person in the shape of loco's `GET /api/auth/current`. */
app.get('/auth/current', (c) => {
  const u = c.var.user
  return u ? c.json({ pid: u.id, name: u.name, email: u.email }) : c.json({ error: 'unauthorized' }, 401)
})

// --- the CRM: /api/crm/* (server/crm), every route needs a session -----------------------------------------------------------------------
app.route('/crm', crm)
app.route('/hooks', hooks) // the site forms: no session

// the debug facade over HTTP (Playwright): /api/_debug/...
import { debugRoutes } from './debug/routes'
app.route('/_debug', debugRoutes)
app.route('/admin', admin) // the admin back office: the shared admin of packages/jsr/admin

app.notFound((c) => c.json({ error: 'not found' }, 404))
// a body that is not JSON at all is a body that cannot be read
app.onError((e, c) => {
  if ('getResponse' in e && typeof (e as { getResponse: unknown }).getResponse === 'function') {
    const res = (e as unknown as { getResponse(): Response }).getResponse()
    if (res.status === 400 && /malformed json/i.test(e.message)) return c.json({ error: 'invalid body' }, 422)
    return res
  }
  console.error(e)
  return c.json({ error: 'internal error' }, 500)
})
