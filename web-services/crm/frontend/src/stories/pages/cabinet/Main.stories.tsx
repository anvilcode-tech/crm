// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AppPage } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Main', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

export const Overview: S = { name: 'Overview', render: () => <AppPage path="/app" /> }
export const Account: S = { name: 'Account', render: () => <AppPage path="/app/account" /> }
export const Finance: S = { name: 'Finance', render: () => <AppPage path="/app/finance" /> }
export const Analytics: S = { name: 'Analytics', render: () => <AppPage path="/app/analytics" /> }
