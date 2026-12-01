// The app spec: a typed model of everything the app is made of and how the parts talk.
// It is data, so the debug panel can draw it, and compare it with what really happens at runtime.

export type NodeKind = 'screen' | 'component' | 'route' | 'middleware' | 'table' | 'mail'
export type SpecLayer = 'frontend' | 'api' | 'data' | 'external'

export interface SpecNode {
  id: string // screen.login, form.register, route.POST /api/auth/login, mw.session, db.users, mail.confirm
  kind: NodeKind
  layer: SpecLayer
  label: string
  doc: string // what it is for, one or two sentences
  path?: string // screens: the URL pattern
}

export interface SpecEdge {
  from: string
  to: string
  label?: string
}

export interface ScenarioStep {
  label: string
  /** an event of the run matches when its `node` is this one (and the optional fields agree) */
  match: { node: string; kind?: string; status?: number | 'ok' | 'error'; name?: string }
}

export interface Scenario {
  id: string
  name: string
  doc: string
  steps: ScenarioStep[]
}

export interface Spec {
  name: string
  version: string
  nodes: SpecNode[]
  edges: SpecEdge[]
  scenarios: Scenario[]
}
