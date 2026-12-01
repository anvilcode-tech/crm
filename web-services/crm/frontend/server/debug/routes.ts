// The same facade over HTTP (/api/_debug/...) for Playwright: seed, switch users, read the last mail.
import { Hono } from 'hono'
import { debugApi } from './api'
import type { Env } from '../app'

export const debugRoutes = new Hono<Env>()
debugRoutes.get('/mails', (c) => c.json(debugApi.mails({ to: c.req.query('to') })))
debugRoutes.post('/reset', async (c) => c.json(debugApi.reset(await c.req.json().catch(() => ({})))))
debugRoutes.post('/login-as', async (c) => c.json(debugApi.loginAs(await c.req.json())))
debugRoutes.post('/mail-mode', async (c) => c.json(debugApi.setMailMode(await c.req.json())))
debugRoutes.get('/tables/:name', (c) => c.json(debugApi.rows({ table: c.req.param('name'), q: c.req.query('q') })))
