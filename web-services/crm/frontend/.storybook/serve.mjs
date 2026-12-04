// The Storybook of the dev stack at https://crm.<DEV_DOMAIN>/storybook (dev/compose/crm.yaml, container crm-storybook).
// The Storybook dev server cannot live under a path (it owns /, /@vite, /src ... which the app's vite already serves on that host), so this serves
// the static build (relative paths: it works under any prefix) and builds it again when the kit changes. A rebuild takes a few seconds; the old
// build is served until the new one is complete. `pnpm storybook` (the dev server with hot reload, http://localhost:6006) is still there outside the stack.
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const PREFIX = '/storybook'
const PORT = Number(process.env.PORT ?? 6006)
const OUT = 'storybook-static'
const WATCH = ['src', 'server', 'mocks', 'shared', '.storybook'] // polled: file events do not reach a container through a bind mount reliably
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.map': 'application/json' }

let building = false
let again = false
function build() {
  if (building) return void (again = true)
  building = true
  const started = Date.now()
  const tmp = `${OUT}.next`
  rmSync(tmp, { recursive: true, force: true })
  const p = spawn('pnpm', ['exec', 'storybook', 'build', '--quiet', '-o', tmp], { stdio: 'inherit' })
  p.on('exit', (code) => {
    if (code === 0) {
      rmSync(OUT, { recursive: true, force: true })
      renameSync(tmp, OUT)
      console.log(`storybook: built in ${Math.round((Date.now() - started) / 1000)} s`)
    } else console.error(`storybook: the build failed (exit ${code}), still serving the previous one`)
    building = false
    if (again) {
      again = false
      build()
    }
  })
}

function newest(dir) {
  if (statSync(dir).isFile()) return statSync(dir).mtimeMs // a single file of the list (the CSS of the cabinet)
  let t = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs)
  }
  return t
}
let seen = Math.max(...WATCH.map(newest))
setInterval(() => {
  const now = Math.max(...WATCH.map(newest))
  if (now > seen) {
    seen = now
    console.log('storybook: a change, building again')
    build()
  }
}, 2000)

createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0])
  if (url === PREFIX) return res.writeHead(301, { location: `${PREFIX}/` }).end()
  if (!url.startsWith(`${PREFIX}/`)) return res.writeHead(404).end()
  if (!existsSync(join(OUT, 'index.html'))) return res.writeHead(503, { 'content-type': 'text/plain', 'retry-after': '10' }).end('Storybook is being built, reload in a few seconds.')
  let rel = normalize(url.slice(PREFIX.length)).replace(/^(\.\.[/\\])+/, '')
  if (rel.endsWith('/')) rel += 'index.html'
  const file = join(OUT, rel)
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
  createReadStream(file).pipe(res)
}).listen(PORT, '0.0.0.0', () => console.log(`storybook: http://0.0.0.0:${PORT}${PREFIX}/`))

build()
