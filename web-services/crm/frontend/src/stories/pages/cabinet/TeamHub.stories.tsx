// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage, firstId } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Team hub', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Wiki: S = { name: 'Wiki', render: () => <AppPage path="/app/wiki" /> }
export const Article: S = { name: 'Article', render: () => <AppPage path={async () => `/app/wiki/${await firstId('/team-hub/wiki')}`} /> }
export const NewArticle: S = { name: 'New article', render: () => <AppPage path="/app/wiki/new" /> }
export const EditArticle: S = { name: 'Edit article', render: () => <AppPage path={async () => `/app/wiki/${await firstId('/team-hub/wiki')}/edit`} /> }
export const Notifications: S = { name: 'Notifications', render: () => <AppPage path="/app/notifications" /> }
export const Comments: S = { name: 'Comments', render: () => <AppPage path="/app/comments" /> }
export const NewComment: S = { name: 'New comment', render: () => <AppPage path="/app/comments/new" /> }
