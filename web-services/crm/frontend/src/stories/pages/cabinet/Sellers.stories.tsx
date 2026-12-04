// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Sellers', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const List: S = { name: 'List', render: () => <AppPage path="/app/sellers" /> }
export const Detail: S = { name: 'Detail', render: () => <AppPage path={async () => `/app/sellers/${await firstId('/sellers')}`} /> }
export const New: S = { name: 'New', render: () => <AppPage path="/app/sellers/new" /> }
export const Edit: S = { name: 'Edit', render: () => <AppPage path={async () => `/app/sellers/${await firstId('/sellers')}/edit`} /> }
