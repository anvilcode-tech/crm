// Vite settings for an app that uses the shared people: `castAlias` is part of `adminCoreAlias` (@lab/admin), `castAvatars()` goes into the plugins. It serves the avatars of
// `packages/cargo/seed/avatars` at `/__cast/<slug>.jpg` in the dev server only: a build never contains them.
import { createReadStream, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const castAlias = { '@lab/cast': fileURLToPath(new URL('./src', import.meta.url)) }
const DIR = fileURLToPath(new URL('../../cargo/seed/avatars/', import.meta.url))

export function castAvatars() {
  return {
    name: 'lab-cast-avatars',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__cast', (req, res, next) => {
        const slug = /^\/([a-z0-9-]+)\.jpg$/.exec((req.url ?? '').split('?')[0])?.[1]
        if (!slug || !existsSync(`${DIR}${slug}.jpg`)) return next()
        res.setHeader('Content-Type', 'image/jpeg')
        createReadStream(`${DIR}${slug}.jpg`).pipe(res)
      })
    },
  }
}
