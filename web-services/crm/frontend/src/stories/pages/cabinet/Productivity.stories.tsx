// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Productivity', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Tasks: S = { name: 'Tasks', render: () => <AppPage path="/app/tasks" /> }
export const Task: S = { name: 'Task', render: () => <AppPage path={async () => `/app/tasks/${await firstId('/tasks')}`} /> }
export const NewTask: S = { name: 'New task', render: () => <AppPage path="/app/tasks/new" /> }
export const EditTask: S = { name: 'Edit task', render: () => <AppPage path={async () => `/app/tasks/${await firstId('/tasks')}/edit`} /> }
export const TimeTracking: S = { name: 'Time tracking', render: () => <AppPage path="/app/time-tracking" /> }
