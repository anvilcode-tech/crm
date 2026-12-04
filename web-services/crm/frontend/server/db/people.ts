// Who plays which part in the demo data (./seed.ts). The prototype and the Storybook have the people of the cast (@lab/cast, the same twelve in every service) with the workspaces, roles
// and positions of the backend seed (backend/src/seed.rs). The public demo (crm.anvilcode.ru/demo, `isDemo()`) has a neutral "Demo User" and his colleagues instead: the characters of the
// cast are internal demo data only. The seed itself is the same for both.
import { CAST, emailOf, PASSWORD, PROTO_ADMIN } from '@lab/cast'
import type { WorkspaceRole } from '../../shared/schemas'
import { isDemo } from '../../src/core/demo'

export interface Account {
  email: string
  password: string
  name: string
}
export interface Member {
  who: Account
  role: WorkspaceRole
  position?: string
}
interface Parts {
  /** the administrator of /app/admin */
  admin: Account
  /** the team of "Demo shop", its owner first */
  shop: Member[]
  /** the team of "Wholesale", the second client, its owner first */
  wholesale: Member[]
  /** the accounts without a workspace */
  alone: Account[]
  /** writes the wiki and the comments together with the owner of "Demo shop" */
  colleague: Account
  /** the names on the tasks; the first one gets the new leads of an automation rule */
  assignees: [string, string, string]
}

function theCast(): Parts {
  const of = (slug: string): Account => ({ email: emailOf(slug), password: PASSWORD, name: CAST.find((p) => p.slug === slug)!.name[0] })
  return {
    admin: PROTO_ADMIN,
    shop: [
      { who: of('iron-man'), role: 'owner', position: 'Director' },
      { who: of('black-widow'), role: 'admin', position: 'Sales manager' },
      { who: of('hermione-granger'), role: 'admin', position: 'Accountant' },
      { who: of('spider-man'), role: 'member', position: 'Sales manager' },
      { who: of('hulk'), role: 'member', position: 'Support specialist' },
      { who: of('luke-skywalker'), role: 'member', position: 'Support specialist' },
      { who: of('lisa-simpson'), role: 'member' },
      { who: of('nikola-tesla'), role: 'member' }, // in both workspaces, to try the switcher
    ],
    wholesale: [{ who: of('doc-brown'), role: 'owner' }, { who: of('nikola-tesla'), role: 'admin' }, { who: of('marty-mcfly'), role: 'member' }],
    alone: [of('marge-simpson'), of('homer-simpson')],
    colleague: of('black-widow'),
    assignees: [of('black-widow').name, of('spider-man').name, of('hulk').name],
  }
}

function theDemo(): Parts {
  const user: Account = { email: 'user@mail.com', password: 'pass', name: 'Demo User' } // src/modules/demo/Demo.tsx signs the visitor in as him
  const admin: Account = { email: 'admin@mail.com', password: 'admin', name: 'Demo Admin' }
  return {
    admin,
    shop: [{ who: user, role: 'owner', position: 'Director' }, { who: admin, role: 'admin', position: 'Sales manager' }],
    wholesale: [{ who: admin, role: 'owner' }],
    alone: [],
    colleague: admin,
    assignees: ['Alex', 'Sam', 'Priya'],
  }
}

export const PARTS: Parts = isDemo() ? theDemo() : theCast()
/** Every account of the seed, once. */
export const ACCOUNTS: Account[] = [...new Map([...[...PARTS.shop, ...PARTS.wholesale].map((m) => m.who), ...PARTS.alone, PARTS.admin].map((a) => [a.email, a])).values()]
