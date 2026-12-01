// The CRM API, mounted at /api/crm (legacy: crm/mod.rs). Every route needs a session.
import { Hono } from 'hono'
import type { Env } from '../app'
import { priceBooks, products } from './catalog'
import { accounts, contacts } from './directory'
import { documents } from './documents'
import { leads } from './leads'
import { overview } from './overview'
import { automation, support } from './support'
import { tasks } from './tasks'
import { teamHub } from './teamhub'

export const crm = new Hono<Env>()

crm.use('*', async (c, next) => (c.var.user ? next() : c.json({ error: 'unauthorized' }, 401)))
crm.route('/', overview) // me, overview, stats, analytics/*
crm.route('/leads', leads)
crm.route('/contacts', contacts)
crm.route('/accounts', accounts)
crm.route('/tasks', tasks)
crm.route('/products', products)
crm.route('/price-books', priceBooks)
crm.route('/documents', documents)
crm.route('/support', support)
crm.route('/automation', automation)
crm.route('/team-hub', teamHub)
