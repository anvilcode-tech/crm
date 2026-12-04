// The internal admin (/app/admin, the shared @lab/admin in the neutral look of the core admin, Penpot file admin), signed in as the administrator of the seed.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage } from '../demo'

const meta: Meta = { title: 'Pages / Admin / Main', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const SignIn: S = { name: 'Sign in', render: () => <AppPage path="/app/admin/login" as={null} /> }
export const Dashboard: S = { name: 'Dashboard', render: () => <AppPage path="/app/admin" as="admin" /> }
export const Sessions: S = { name: 'Sessions', render: () => <AppPage path="/app/admin/sessions" as="admin" /> }
export const Profile: S = { name: 'Profile', render: () => <AppPage path="/app/admin/profile" as="admin" /> }
