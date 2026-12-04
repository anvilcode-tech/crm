// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Projects', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Projects: S = { name: 'Projects', render: () => <AppPage path="/app/projects" /> }
export const Roadmap: S = { name: 'Roadmap', render: () => <AppPage path={async () => `/app/projects/${await firstId('/projects')}`} /> }
export const NewProject: S = { name: 'New project', render: () => <AppPage path="/app/projects/new" /> }
export const EditProject: S = { name: 'Edit project', render: () => <AppPage path={async () => `/app/projects/${await firstId('/projects')}/edit`} /> }
export const NewFeature: S = { name: 'New feature', render: () => <AppPage path={async () => `/app/projects/${await firstId('/projects')}/feature`} /> }
