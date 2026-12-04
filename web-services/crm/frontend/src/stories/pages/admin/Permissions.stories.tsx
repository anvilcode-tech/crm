// The internal admin (/app/admin, the shared @lab/admin in the neutral look of the core admin, Penpot file admin), signed in as the administrator of the seed.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Admin / Permissions', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const List: S = { name: 'List', render: () => <AppPage path="/app/admin/permissions" as="admin" /> }
export const New: S = { name: 'New', render: () => <AppPage path="/app/admin/permissions/new" as="admin" /> }
export const Edit: S = { name: 'Edit', render: () => <AppPage path={async () => `/app/admin/permissions/${await firstId('/api/admin/permissions')}/edit`} as="admin" /> }
