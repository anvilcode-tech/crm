// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Support', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Tickets: S = { name: 'Tickets', render: () => <AppPage path="/app/support" /> }
export const Ticket: S = { name: 'Ticket', render: () => <AppPage path={async () => `/app/support/${await firstId('/support')}`} /> }
export const NewTicket: S = { name: 'New ticket', render: () => <AppPage path="/app/support/new" /> }
export const EditTicket: S = { name: 'Edit ticket', render: () => <AppPage path={async () => `/app/support/${await firstId('/support')}/edit`} /> }
