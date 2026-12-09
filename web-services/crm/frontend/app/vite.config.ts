import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { adminCoreResolve } from '../../../../packages/jsr/admin/vite.js'

// Two ways to run it:
// - on the host: `pnpm dev`, the API is the backend binary on :5160, proxied;
// - in the dev stack (dev/compose/anvilcrm.yaml, DEV_DOMAIN set): traefik sends /api to the backend container and everything else here, the hot-reload socket goes through 443.
// The shared admin (/app/admin) is the source of packages/jsr/admin (`@lab/admin`, with `@lab/toast` and `@lab/cast`): `adminCoreResolve` aliases it and takes react,
// the router, the query client and zod from this app, so there is one copy of each. In the stack the repository's packages/ is mounted at /packages, which is where
// ../../../../packages resolves from /app/frontend/app.
const domain = process.env.DEV_DOMAIN
const behindTraefik = domain ? { hmr: { host: `crm.${domain}`, clientPort: 443, protocol: 'wss' as const }, watch: { usePolling: true } } : {}

// In production the backend serves the built app itself (STATIC_DIR).
export default defineConfig({
  plugins: [react()],
  resolve: adminCoreResolve(),
  server: {
    port: Number(process.env.PORT ?? 5173),
    allowedHosts: true,
    proxy: domain ? undefined : { '/api': process.env.ANVILCRM_API ?? 'http://localhost:5160' },
    fs: { allow: ['../../../..', '/packages'] },
    ...behindTraefik,
  },
})
