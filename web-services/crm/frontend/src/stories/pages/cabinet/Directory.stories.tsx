// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Directory', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Contacts: S = { name: 'Contacts', render: () => <AppPage path="/app/contacts" /> }
export const Contact: S = { name: 'Contact', render: () => <AppPage path={async () => `/app/contacts/${await firstId('/contacts/search')}`} /> }
export const NewContact: S = { name: 'New contact', render: () => <AppPage path="/app/contacts/new" /> }
export const EditContact: S = { name: 'Edit contact', render: () => <AppPage path={async () => `/app/contacts/${await firstId('/contacts/search')}/edit`} /> }
