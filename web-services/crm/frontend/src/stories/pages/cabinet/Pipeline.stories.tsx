// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Pipeline', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Leads: S = { name: 'Leads', render: () => <AppPage path="/app/leads" /> }
export const Lead: S = { name: 'Lead', render: () => <AppPage path={async () => `/app/leads/${await firstId('/leads')}`} /> }
export const NewLead: S = { name: 'New lead', render: () => <AppPage path="/app/leads/new" /> }
export const EditLead: S = { name: 'Edit lead', render: () => <AppPage path={async () => `/app/leads/${await firstId('/leads')}/edit`} /> }
export const Board: S = { name: 'Board', render: () => <AppPage path="/app/pipeline" /> }
export const Quotes: S = { name: 'Quotes', render: () => <AppPage path="/app/quotes" /> }
export const Quote: S = { name: 'Quote', render: () => <AppPage path={async () => `/app/quotes/${await firstId('/documents/quotes')}`} /> }
export const NewQuote: S = { name: 'New quote', render: () => <AppPage path="/app/quotes/new" /> }
export const EditQuote: S = { name: 'Edit quote', render: () => <AppPage path={async () => `/app/quotes/${await firstId('/documents/quotes')}/edit`} /> }
export const Documents: S = { name: 'Documents', render: () => <AppPage path="/app/documents" /> }
export const Document: S = { name: 'Document', render: () => <AppPage path={async () => `/app/documents/${await firstId('/documents')}`} /> }
export const NewDocument: S = { name: 'New document', render: () => <AppPage path="/app/documents/new" /> }
export const EditDocument: S = { name: 'Edit document', render: () => <AppPage path={async () => `/app/documents/${await firstId('/documents')}/edit`} /> }
