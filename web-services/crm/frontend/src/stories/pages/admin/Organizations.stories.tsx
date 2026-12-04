// The internal admin (/app/admin, the shared @lab/admin in the neutral look of the core admin, Penpot file admin), signed in as the administrator of the seed.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Admin / Organizations', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const List: S = { name: 'List', render: () => <AppPage path="/app/admin/organizations" as="admin" /> }
export const Detail: S = { name: 'Detail', render: () => <AppPage path={async () => `/app/admin/organizations/${await firstId('/admin/organizations')}`} as="admin" /> }
