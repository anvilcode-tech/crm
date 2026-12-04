// Storybook of the crm cabinet: `pnpm storybook` (http://localhost:6006), `pnpm build-storybook` (static, storybook-static/); in the dev stack at
// https://crm.service-lab.test/storybook (container crm-storybook, .storybook/serve.mjs). Every page of the app is a story (src/stories/pages/): the real app
// on the demo data of the in-page backend, at the widths of the Penpot boards (file crm, page Cabinet: 1440, 768, 375).
// It uses its own small vite config (.storybook/vite.config.ts): the app's vite.config.ts adds the dev-only panels, which stories do not need.
import type { StorybookConfig } from '@storybook/react-vite'

const config: StorybookConfig = {
  framework: { name: '@storybook/react-vite', options: { builder: { viteConfigPath: '.storybook/vite.config.ts' } } },
  stories: ['../src/**/*.mdx', '../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  core: { disableTelemetry: true },
}
export default config
