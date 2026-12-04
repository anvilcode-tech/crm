// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Automation', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Rules: S = { name: 'Rules', render: () => <AppPage path="/app/automation" /> }
export const Rule: S = { name: 'Rule', render: () => <AppPage path={async () => `/app/automation/${await firstId('/automation')}`} /> }
export const NewRule: S = { name: 'New rule', render: () => <AppPage path="/app/automation/new" /> }
export const EditRule: S = { name: 'Edit rule', render: () => <AppPage path={async () => `/app/automation/${await firstId('/automation')}/edit`} /> }
export const Integrations: S = { name: 'Integrations', render: () => <AppPage path="/app/integrations" /> }
export const ImportAndExport: S = { name: 'Import and export', render: () => <AppPage path="/app/data" /> }
