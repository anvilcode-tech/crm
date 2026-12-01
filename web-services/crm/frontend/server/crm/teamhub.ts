// The team hub (legacy: crm/communication): comments with @mentions, the notifications they make, and the wiki.
import { Hono } from 'hono'
import { ArticleInput, COMMENT_ENTITY_TYPES, CommentInput, MarkRead, type Comment } from '../../shared/schemas'
import type { Env } from '../app'
import { nowIso } from '../db/repo'
import { body, chars, fail, handle, me, trim, type C } from './util'

export const teamHub = new Hono<Env>()

const notFound = (c: C) => c.json({ error: 'Resource not found' }, 404)

/** A required text of at most `max` characters; the error is the text of the 400. */
function text(value: string | null | undefined, label: string, max: number): { value: string } | string {
  const v = trim(value)
  if (!v) return `${label} is required`
  if (chars(v) > max) return `${label} must be at most ${max} characters`
  return { value: v }
}
/** The first failing field of a list of checks, or all the values. */
function all<T extends Record<string, { value: string } | string>>(checks: T): { [K in keyof T]: string } | string {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(checks)) {
    if (typeof v === 'string') return v
    out[k] = v.value
  }
  return out as { [K in keyof T]: string }
}

/** The names after an @ (letters, digits, `_`, `-`, `.`), in order, once each (a trailing dot is not part of a name). */
export function mentionsIn(bodyText: string): string[] {
  const out: string[] = []
  let token = ''
  let inMention = false
  const push = (t: string) => {
    const name = t.replace(/\.+$/, '')
    if (name && !out.includes(name)) out.push(name)
  }
  for (const ch of [...bodyText, ' ']) {
    if (ch === '@') {
      if (inMention) push(token)
      token = ''
      inMention = true
    } else if (inMention && /^[A-Za-z0-9_.-]$/.test(ch)) token += ch
    else if (inMention) {
      push(token)
      token = ''
      inMention = false
    }
  }
  return out
}

// --- comments -----------------------------------------------------------------------------------------------------------------------------
teamHub.get('/comments', async (c) => {
  const type = c.req.query('entity_type')
  const id = c.req.query('entity_id')
  if (type === undefined || id === undefined) return fail(c, 400, 'entity_type and entity_id are required')
  return c.json((await c.var.repo.all('comments')).filter((x) => x.entity_type === type && x.entity_id === id).sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0)))
})

teamHub.post('/comments', body(CommentInput), async (c) => {
  const input = c.req.valid('json')
  const type = text(input.entity_type, 'Entity type', 32)
  if (typeof type === 'string') return fail(c, 400, type)
  if (!(COMMENT_ENTITY_TYPES as readonly string[]).includes(type.value)) return fail(c, 400, 'Entity type must be workspace, project, task, contact, or deal')
  const f = all({
    entity_id: text(input.entity_id, 'Entity id', 128),
    author_id: text(input.author_id ?? handle(c), 'Author id', 80),
    author_name: text(input.author_name ?? me(c).name, 'Author name', 120),
    body: text(input.body, 'Comment', 4000),
  })
  if (typeof f === 'string') return fail(c, 400, f)
  const { repo } = c.var
  const mentions = mentionsIn(f.body)
  const comment = await repo.insert('comments', 'comment', { entity_type: type.value as Comment['entity_type'], entity_id: f.entity_id, author_id: f.author_id, author_name: f.author_name, body: f.body, mentions, created_at: nowIso() })
  for (const user of mentions.filter((m) => m !== f.author_id)) {
    await repo.insert('notifications', 'notif', { user_id: user, actor_id: f.author_id, actor_name: f.author_name, kind: 'mention', message: `${f.author_name} mentioned you in a comment`, entity_type: comment.entity_type, entity_id: comment.entity_id, comment_id: comment.id, read: false, created_at: nowIso() })
  }
  return c.json(comment, 201)
})

// --- notifications ------------------------------------------------------------------------------------------------------------------------
teamHub.get('/notifications', async (c) => {
  const user = text(c.req.query('user_id') ?? handle(c), 'User id', 80)
  if (typeof user === 'string') return fail(c, 400, user)
  // newest first: the later row of the same millisecond is the newer one
  const rows = (await c.var.repo.all('notifications')).filter((n) => n.user_id === user.value).reverse()
  return c.json(rows.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0)))
})

teamHub.patch('/notifications/:id', body(MarkRead), async (c) => {
  const user = text(c.req.valid('json').user_id ?? handle(c), 'User id', 80)
  if (typeof user === 'string') return fail(c, 400, user)
  const row = await c.var.repo.get('notifications', c.req.param('id'))
  if (!row || row.user_id !== user.value) return notFound(c)
  return c.json(await c.var.repo.update('notifications', row.id, { read: true }))
})

// --- the wiki -----------------------------------------------------------------------------------------------------------------------------
function articleFields(c: C, input: { title: string; summary: string; body: string; author_id?: string | null; author_name?: string | null }) {
  return all({
    title: text(input.title, 'Title', 160),
    summary: text(input.summary, 'Summary', 500),
    body: text(input.body, 'Article body', 20000),
    author_id: text(input.author_id ?? handle(c), 'Author id', 80),
    author_name: text(input.author_name ?? me(c).name, 'Author name', 120),
  })
}

teamHub.get('/wiki', async (c) => c.json((await c.var.repo.all('articles')).reverse().sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0))))

teamHub.post('/wiki', body(ArticleInput), async (c) => {
  const f = articleFields(c, c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  return c.json(await c.var.repo.insert('articles', 'article', { ...f, updated_at: nowIso() }), 201)
})

teamHub.get('/wiki/:id', async (c) => {
  const row = await c.var.repo.get('articles', c.req.param('id'))
  return row ? c.json(row) : notFound(c)
})

teamHub.patch('/wiki/:id', body(ArticleInput), async (c) => {
  const f = articleFields(c, c.req.valid('json'))
  if (typeof f === 'string') return fail(c, 400, f)
  const row = await c.var.repo.update('articles', c.req.param('id'), { ...f, updated_at: nowIso() })
  return row ? c.json(row) : notFound(c)
})

teamHub.delete('/wiki/:id', async (c) => ((await c.var.repo.remove('articles', c.req.param('id'))) ? c.body(null, 204) : notFound(c)))


