// The people of every service, for the prototypes (the backend in the page, `frontend/server`), the dev panel and the e2e tests. The list is `packages/cargo/seed/cast.json`, the same file the
// Rust seeds are built from, so a prototype and the real service have the same people with the same e-mails and password.
import people from '../../../cargo/seed/cast.json'

export interface CastPerson {
  slug: string
  /** `[English, Russian]` */
  name: [string, string]
  /** what the person does, `[English, Russian]` */
  role: [string, string]
}

export const CAST = people as CastPerson[]
/** The password of everybody in the cast. */
export const PASSWORD = 'pass'
export const emailOf = (slug: string) => `${slug}@gmail.com`
/** A person of the cast by slug; an unknown slug is a mistake of the seed. */
export function person(slug: string): CastPerson {
  const p = CAST.find((x) => x.slug === slug)
  if (!p) throw new Error(`${slug} is not in the cast (packages/cargo/seed/cast.json)`)
  return p
}

/** The administrator of a prototype: it runs in the browser and has no APP_ADMIN_LOGIN, whose password must never be in a bundle. The real services have no such account. */
export const PROTO_ADMIN = { name: 'Administrator', email: 'admin@mail.com', password: 'admin' } as const

/** The picture of a person, served by the dev server only (`castAvatars` of ./vite.js). A build has none: the pictures are film stills and are never published. */
export const avatarOf = (slug: string): string | null => ((import.meta as { env?: { DEV?: boolean } }).env?.DEV ? `/__cast/${slug}.jpg` : null)
