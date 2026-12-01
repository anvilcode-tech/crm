// Network rules of the latency simulator: slow a route down or make it fail, to see loading and error states.
export interface Rule {
  id: string
  match: string // 'METHOD /path/*', '*' for anything
  delayMs: number
  failStatus: number // 0 = do not fail
  failRate: number // 0..1
  enabled: boolean
}

export const rules: Rule[] = []

let n = 0
export function addRule(r: Partial<Rule> = {}): Rule {
  const rule: Rule = { id: `rule${++n}`, match: 'GET /api/*', delayMs: 800, failStatus: 0, failRate: 1, enabled: true, ...r }
  rules.push(rule)
  return rule
}

export function matchRules(method: string, path: string): Rule[] {
  const key = `${method} ${path}`
  return rules.filter((r) => {
    if (!r.enabled) return false
    if (r.match === '*') return true
    const re = new RegExp('^' + r.match.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
    return re.test(key)
  })
}
