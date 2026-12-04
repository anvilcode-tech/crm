import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { adminCoreResolve } from '../../../packages/jsr/admin/vite.js'
import { uiAlias } from '../../../prototypes/ui/vite.js'
import aiComments from '../../../prototypes/ai-comments-plugin.js'
import { castAvatars } from '../../../packages/jsr/cast/vite.js'

const PANEL_DIR = new URL('../../../prototypes/debug-panel/extension/', import.meta.url).pathname
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }

// Dev only: the debug panel (the files of the Chrome extension) is served at /__panel/ and its
// in-page agent is added to the page, so the panel also works without the extension, docked in the app.
function debugPanel(): Plugin {
  return {
    name: 'debug-panel',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__panel', async (req, res, next) => {
        const rel = normalize((req.url ?? '/').split('?')[0]!).replace(/^(\.\.[/\\])+/, '')
        try {
          const body = await readFile(join(PANEL_DIR, rel === '/' ? 'panel.html' : rel))
          res.setHeader('content-type', TYPES[extname(rel)] ?? 'application/octet-stream')
          res.setHeader('cache-control', 'no-store')
          res.end(body)
        } catch {
          next()
        }
      })
    },
    transformIndexHtml: () => [{ tag: 'script', attrs: { src: '/__panel/agent.js' }, injectTo: 'head-prepend' }],
  }
}

// Review comments: the panel of the ai-comments backend (ai-comments/, address AI_COMMENTS_URL) is put into every page of this dev server; the token, the project
// and the machine are filled in on the page. The agent of the machine listens through the /mcp of the backend, so nothing here starts or watches an agent.

// Dev: served behind traefik at https://crm.service-lab.test (dev/compose.yml), which sends /api and /ws to the loco backend.
// The browser reaches the hot reload through traefik too (wss on 443).
// The socket has its own path, `/__hmr`: traefik sends the prefix `/__` to vite (dev/compose.yml), while `/` is the loco backend's (the public pages), so `wss://host/` never reached vite.
const behindTraefik = process.env.DEV_DOMAIN ? { hmr: { host: `crm.${process.env.DEV_DOMAIN}`, clientPort: 443, protocol: 'wss' as const, path: '/__hmr' } } : {}

// The public demo (`pnpm build:demo`, VITE_PROTO_BUILD=1 VITE_DEMO=1, the in-page backend): the same app under /demo, into dist-demo; the frontend image serves it at /demo/.
const demo = process.env.VITE_DEMO === '1'
export default defineConfig({
  base: demo ? '/demo/' : '/',
  build: demo ? { outDir: 'dist-demo' } : undefined,
  plugins: [tanstackRouter({ target: 'react', routesDirectory: './src/routes', generatedRouteTree: './src/routeTree.gen.ts' }), react(), debugPanel(), castAvatars(), aiComments()],
  resolve: { ...adminCoreResolve(), alias: { ...adminCoreResolve().alias, ...uiAlias } },
  server: { port: 5173, allowedHosts: true, ...behindTraefik, watch: { usePolling: !!process.env.DEV_DOMAIN }, fs: { allow: ['../../..'] } },
})
