// Projects and their roadmaps: the rules of backend/src/services/projects.rs.
import { Hono } from 'hono'
import { FEATURE_RELEASES, FEATURE_STATES, FEATURE_TESTS, FeatureInput, ProjectInput, RoadmapInput, type Project, type ProjectDetail, type ProjectFeature } from '../../shared/schemas'
import type { z } from 'zod'
import type { Env } from '../app'
import { nowIso, type Out } from '../db/repo'
import { body, fail, notFound, orNull, trim, type C } from './util'

export const projects = new Hono<Env>()

type Row = Out<'projects'>
type FeatureFields = Omit<ProjectFeature, 'id' | 'project_id'>

const lines = (v: string[] | null | undefined) => (v ?? []).map((s) => s.trim()).filter(Boolean)

function view(row: Row, customerName: string | null, features: ProjectFeature[]): Project {
  return { ...row, customer_name: customerName, features: features.length, released: features.filter((f) => f.web_release === 'production').length }
}

async function detail(c: C, row: Row): Promise<ProjectDetail> {
  const roadmap = (await c.var.repo.where('project_features', 'project_id', row.id)) as ProjectFeature[]
  const customer = row.customer_id ? await c.var.repo.get('customers', row.customer_id) : null
  return { ...view(row, customer?.name ?? null, roadmap), roadmap }
}

/** The fields of a project, or the answer of a broken rule. */
async function check(c: C, input: z.infer<typeof ProjectInput>) {
  const name = input.name.trim()
  if (!name) return fail(c, 400, 'Project name is required')
  const customer_id = orNull(input.customer_id)
  if (customer_id && !(await c.var.repo.get('customers', customer_id))) return notFound(c, 'Customer')
  return { name, website: trim(input.website), description: trim(input.description), customer_id, next_steps: lines(input.next_steps), updated_at: nowIso() }
}

/** The fields of a feature, or the text of a broken rule. */
function featureFields(input: z.infer<typeof FeatureInput>): FeatureFields | string {
  const name = input.name.trim()
  if (!name) return 'Feature name is required'
  const group = input.group.trim()
  if (!group) return 'Group is required'
  const picks = [
    ['web', 'Web', FEATURE_STATES, 'missing'],
    ['phone', 'Phone app', FEATURE_STATES, 'na'],
    ['web_release', 'Release', FEATURE_RELEASES, 'none'],
    ['phone_release', 'Release', FEATURE_RELEASES, 'none'],
    ['tests', 'Tests', FEATURE_TESTS, 'none'],
  ] as const
  const picked: Record<string, string> = {}
  for (const [key, label, list, fallback] of picks) {
    const v = orNull(input[key]) ?? fallback
    if (!(list as readonly string[]).includes(v)) return `${label} must be one of: ${list.join(', ')}`
    picked[key] = v
  }
  return {
    ...(picked as Pick<FeatureFields, 'web' | 'phone' | 'web_release' | 'phone_release' | 'tests'>),
    group, name, description: trim(input.description), rerun: input.rerun ?? false, missing: lines(input.missing), tasks: lines(input.tasks), test_files: lines(input.test_files),
  }
}

projects.get('/', async (c) => {
  const { repo } = c.var
  const features = (await repo.all('project_features')) as ProjectFeature[]
  const customers = new Map((await repo.all('customers')).map((x) => [x.id, x.name]))
  return c.json((await repo.all('projects')).map((p) => view(p, (p.customer_id && customers.get(p.customer_id)) || null, features.filter((f) => f.project_id === p.id))))
})

projects.post('/', body(ProjectInput), async (c) => {
  const f = await check(c, c.req.valid('json'))
  if (f instanceof Response) return f
  return c.json(await detail(c, await c.var.repo.insert('projects', 'project', f)), 201)
})

projects.get('/:id', async (c) => {
  const row = await c.var.repo.get('projects', c.req.param('id'))
  return row ? c.json(await detail(c, row)) : notFound(c, 'Project')
})

projects.put('/:id', body(ProjectInput), async (c) => {
  if (!(await c.var.repo.get('projects', c.req.param('id')))) return notFound(c, 'Project')
  const f = await check(c, c.req.valid('json'))
  if (f instanceof Response) return f
  return c.json(await detail(c, (await c.var.repo.update('projects', c.req.param('id'), f))!))
})

projects.delete('/:id', async (c) => {
  if (!(await c.var.repo.remove('projects', c.req.param('id')))) return notFound(c, 'Project')
  await c.var.repo.removeWhere('project_features', 'project_id', c.req.param('id')) // the foreign key cascades
  return c.body(null, 204)
})

projects.put('/:id/roadmap', body(RoadmapInput), async (c) => {
  const { repo } = c.var
  const id = c.req.param('id')
  if (!(await repo.get('projects', id))) return notFound(c, 'Project')
  const input = c.req.valid('json')
  const rows: FeatureFields[] = []
  for (const x of input.features) {
    const f = featureFields(x)
    if (typeof f === 'string') return fail(c, 400, f)
    rows.push(f)
  }
  await repo.removeWhere('project_features', 'project_id', id)
  for (const f of rows) await repo.insert('project_features', 'feature', { ...f, project_id: id })
  return c.json(await detail(c, (await repo.update('projects', id, { ...(input.next_steps && { next_steps: lines(input.next_steps) }), updated_at: nowIso() }))!))
})

projects.post('/:id/features', body(FeatureInput), async (c) => {
  const { repo } = c.var
  const id = c.req.param('id')
  if (!(await repo.get('projects', id))) return notFound(c, 'Project')
  const f = featureFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await repo.insert('project_features', 'feature', { ...f, project_id: id })
  await repo.update('projects', id, { updated_at: nowIso() })
  return c.json(row, 201)
})

/** The feature of the address, when the project and the feature are there and belong together; else the answer. */
async function featureOf(c: C, id: string, featureId: string) {
  if (!(await c.var.repo.get('projects', id))) return notFound(c, 'Project')
  const row = await c.var.repo.get('project_features', featureId)
  return row && row.project_id === id ? row : notFound(c, 'Feature')
}

projects.put('/:id/features/:feature', body(FeatureInput), async (c) => {
  const { id, feature } = c.req.param()
  const old = await featureOf(c, id, feature)
  if (old instanceof Response) return old
  const f = featureFields(c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('project_features', feature, f)
  await c.var.repo.update('projects', id, { updated_at: nowIso() })
  return c.json(row)
})

projects.delete('/:id/features/:feature', async (c) => {
  const { id, feature } = c.req.param()
  const old = await featureOf(c, id, feature)
  if (old instanceof Response) return old
  await c.var.repo.remove('project_features', feature)
  await c.var.repo.update('projects', id, { updated_at: nowIso() })
  return c.body(null, 204)
})
