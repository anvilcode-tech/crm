// A tiny pseudo SQL for the store console: select with filters, delete with filters. No joins, no OR, no subqueries.
//   select * from tasks where assigneeId = u_8 and done = false order by createdAt desc limit 20
//   select name, email where active = false          (the table defaults to the one that is open)
//   delete from tasks where done = true
// Values: 'quoted text', numbers, true, false, null, or a bare word such as u_8.

export type Op = '=' | '!=' | '<' | '>' | '<=' | '>=' | 'like' | 'in' | 'is null' | 'is not null'
export interface Cond {
  col: string
  op: Op
  val?: unknown
}
export type Plan =
  | { kind: 'select'; table: string; columns: string[] | null; conds: Cond[]; sort?: string; dir: 'asc' | 'desc'; limit?: number }
  | { kind: 'delete'; table: string; conds: Cond[] }

const TOKEN = /\s*(?:('(?:[^']|'')*')|("(?:[^"]|"")*")|(<=|>=|!=|<>|=|<|>)|([(),*])|([^\s,()=<>!'"]+))/y

function tokenize(text: string): { t: string; quoted?: boolean }[] {
  const out: { t: string; quoted?: boolean }[] = []
  TOKEN.lastIndex = 0
  const s = text.trim().replace(/[;\s]+$/, '')
  let m: RegExpExecArray | null
  while (TOKEN.lastIndex < s.length && (m = TOKEN.exec(s))) {
    if (m[1]) out.push({ t: m[1].slice(1, -1).replace(/''/g, "'"), quoted: true })
    else if (m[2]) out.push({ t: m[2].slice(1, -1).replace(/""/g, '"'), quoted: true })
    else out.push({ t: (m[3] ?? m[4] ?? m[5])! })
  }
  if (TOKEN.lastIndex < s.length) throw new Error(`cannot read near: ${s.slice(TOKEN.lastIndex, TOKEN.lastIndex + 12)}`)
  return out
}

function value(tok: { t: string; quoted?: boolean } | undefined): unknown {
  if (!tok) throw new Error('a value is missing')
  if (tok.quoted) return tok.t
  const l = tok.t.toLowerCase()
  if (l === 'true') return true
  if (l === 'false') return false
  if (l === 'null') return null
  if (tok.t !== '' && !isNaN(Number(tok.t))) return Number(tok.t)
  return tok.t
}

export function parseSql(text: string, defaultTable: string): Plan {
  const toks = tokenize(text)
  let i = 0
  const word = () => (toks[i] && !toks[i]!.quoted ? toks[i]!.t.toLowerCase() : undefined)
  const next = () => toks[i++]
  const expectWord = (w: string) => {
    if (word() !== w) throw new Error(`expected ${w.toUpperCase()}`)
    i++
  }

  const verb = word()
  if (verb !== 'select' && verb !== 'delete') throw new Error('start with SELECT or DELETE')
  i++

  let columns: string[] | null = null
  if (verb === 'select') {
    if (toks[i]?.t === '*') {
      i++
    } else {
      columns = []
      while (i < toks.length && word() !== 'from' && word() !== 'where' && word() !== 'order' && word() !== 'limit') {
        if (toks[i]!.t === ',') {
          i++
          continue
        }
        columns.push(next()!.t)
      }
      if (!columns.length) columns = null
    }
  }
  let table = defaultTable
  if (word() === 'from') {
    i++
    table = next()?.t ?? ''
    if (!table) throw new Error('table name is missing after FROM')
  } else if (verb === 'delete' && toks[i] && !['where'].includes(word() ?? '')) {
    table = next()!.t // "delete tasks where ..."
  }

  const conds: Cond[] = []
  if (word() === 'where') {
    i++
    for (;;) {
      const col = next()?.t
      if (!col) throw new Error('a column is missing after WHERE/AND')
      const op = toks[i]?.quoted ? '' : (toks[i]?.t ?? '').toLowerCase()
      i++
      if (op === 'is') {
        if (word() === 'not') {
          i++
          expectWord('null')
          conds.push({ col, op: 'is not null' })
        } else {
          expectWord('null')
          conds.push({ col, op: 'is null' })
        }
      } else if (op === 'in') {
        if (toks[i]?.t !== '(') throw new Error('IN needs (a, b, c)')
        i++
        const vals: unknown[] = []
        while (toks[i] && toks[i]!.t !== ')') {
          if (toks[i]!.t === ',') i++
          else vals.push(value(next()))
        }
        i++
        conds.push({ col, op: 'in', val: vals })
      } else if (op === 'like') {
        conds.push({ col, op: 'like', val: String(value(next())) })
      } else if (['=', '!=', '<>', '<', '>', '<=', '>='].includes(op)) {
        conds.push({ col, op: (op === '<>' ? '!=' : op) as Op, val: value(next()) })
      } else throw new Error(`unknown operator after ${col}: ${op || '(nothing)'}`)
      if (word() === 'and') {
        i++
        continue
      }
      break
    }
  }

  if (verb === 'delete') {
    if (i < toks.length) throw new Error(`unexpected: ${toks[i]!.t}`)
    return { kind: 'delete', table, conds }
  }

  let sort: string | undefined
  let dir: 'asc' | 'desc' = 'asc'
  let limit: number | undefined
  while (i < toks.length) {
    const w = word()
    if (w === 'order') {
      i++
      expectWord('by')
      sort = next()?.t
      if (word() === 'desc' || word() === 'asc') dir = next()!.t.toLowerCase() as 'asc' | 'desc'
    } else if (w === 'limit') {
      i++
      limit = Number(next()?.t)
      if (!Number.isInteger(limit) || limit < 1) throw new Error('LIMIT needs a positive number')
    } else throw new Error(`unexpected: ${toks[i]!.t}`)
  }
  return { kind: 'select', table, columns, conds, sort, dir, limit }
}

const same = (a: unknown, b: unknown) => (a === b ? true : a == null || b == null ? false : String(a) === String(b))
const num = (a: unknown, b: unknown): [number | string, number | string] => (typeof a === 'number' && typeof b === 'number' ? [a, b] : [String(a), String(b)])

export function matches(row: Record<string, unknown>, c: Cond): boolean {
  const v = row[c.col]
  switch (c.op) {
    case '=':
      return same(v, c.val)
    case '!=':
      return !same(v, c.val)
    case 'is null':
      return v == null
    case 'is not null':
      return v != null
    case 'in':
      return (c.val as unknown[]).some((x) => same(v, x))
    case 'like': {
      const re = new RegExp('^' + String(c.val).replace(/[.+?^${}()|[\]\\*]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i')
      return v != null && re.test(String(v))
    }
    default: {
      if (v == null) return false
      const [a, b] = num(v, c.val)
      return c.op === '<' ? a < b : c.op === '>' ? a > b : c.op === '<=' ? a <= b : a >= b
    }
  }
}

const quote = (v: unknown) => (typeof v === 'string' ? (/^[\w.@-]+$/.test(v) && isNaN(Number(v)) && !['true', 'false', 'null'].includes(v.toLowerCase()) ? v : `'${v.replace(/'/g, "''")}'`) : String(v))

export function condsToSql(conds: Cond[]): string {
  return conds
    .map((c) => (c.op === 'is null' || c.op === 'is not null' ? `${c.col} ${c.op}` : c.op === 'in' ? `${c.col} in (${(c.val as unknown[]).map(quote).join(', ')})` : `${c.col} ${c.op} ${quote(c.val)}`))
    .join(' and ')
}
