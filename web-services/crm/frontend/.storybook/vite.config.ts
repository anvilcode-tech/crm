// The vite config of Storybook: React and the aliases of the shared admin and the shared UI (@lab/admin, @lab/ui), nothing else. VITE_STORYBOOK makes the app keep
// its own browser storage (crm.storybook.*) and run on the in-page backend (src/core/demo.ts, src/core/mode.ts); the build may hold that backend, as a prototype build does.
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { adminCoreResolve } from '../../../../packages/jsr/admin/vite.js'
import { uiAlias } from '../../../../prototypes/ui/vite.js'

export default defineConfig({
  plugins: [react()],
  define: { 'import.meta.env.VITE_PROTO_BUILD': JSON.stringify('1'), 'import.meta.env.VITE_STORYBOOK': JSON.stringify('1') },
  resolve: { ...adminCoreResolve(), alias: { ...adminCoreResolve().alias, ...uiAlias } },
  server: { fs: { allow: [fileURLToPath(new URL('../../../../', import.meta.url))] } },
})
