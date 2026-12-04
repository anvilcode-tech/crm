// The CRM API, mounted at /api/crm (backend/src/controllers/crm.rs). Every route needs a session; the data routes work inside the workspace of the request
// (the header `X-Workspace`, else the person's first workspace: server/crm/workspaces.ts).
import { Hono } from 'hono'
import type { Env } from '../app'
import { priceBooks, products } from './catalog'
import { projects } from './projects'
import { contacts } from './directory'
import { documents } from './documents'
import { exchange } from './exchange'
import { integrations } from './integrations'
import { leads } from './leads'
import { overview } from './overview'
import { workspaces, workspaceScope } from './workspaces'
import { customers, finance, orders, sellers } from './sales'
import { automation, support } from './support'
import { tasks } from './tasks'
import { teamHub } from './teamhub'

export const crm = new Hono<Env>()

crm.use('*', async (c, next) => (c.var.user ? next() : c.json({ error: 'unauthorized' }, 401)))
crm.use('*', workspaceScope) // every route but /me, /workspaces and /admin/organizations
crm.route('/', overview) // me, overview, stats, analytics/*
crm.route('/', workspaces) // workspaces, workspace, team, admin/organizations
crm.route('/leads', leads)
crm.route('/contacts', contacts)
crm.route('/customers', customers)
crm.route('/sellers', sellers)
crm.route('/orders', orders)
crm.route('/finance', finance)
crm.route('/projects', projects) // the projects and their roadmaps
crm.route('/tasks', tasks)
crm.route('/products', products)
crm.route('/price-books', priceBooks)
crm.route('/documents', documents)
crm.route('/support', support)
crm.route('/automation', automation)
crm.route('/team-hub', teamHub)
crm.route('/', integrations) // integrations, automation-runs
crm.route('/', exchange) // import, export
