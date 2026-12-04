// Pages of the cabinet (/app/...), signed in as the owner of the demo workspace, on the demo data of the in-page backend (../demo.tsx). The viewport toolbar has the
// widths of the Penpot boards (file crm, page Cabinet: 1440 | 768 | 375). A page of one record opens the first record of its list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { getToken } from '../../../core/api'
import { AppPage } from '../demo'

const meta: Meta = { title: 'Pages / Cabinet / Workspace', parameters: { layout: 'fullscreen' } }
export default meta

type S = StoryObj

/** The id of a member of the demo workspace who is not the signed-in person, for the page of a person. */
async function teamMember(): Promise<string> {
  const r = await fetch('/api/crm/team', { headers: { authorization: `Bearer ${getToken() ?? ''}` } })
  const t = (await r.json()) as { members?: { id: string; me: boolean }[] }
  return t.members?.find((m) => !m.me)?.id ?? t.members?.[0]?.id ?? ''
}

export const AllWorkspaces: S = { name: 'All workspaces', render: () => <AppPage path="/app/workspaces" /> }
export const WorkspaceSettings: S = { name: 'Workspace settings', render: () => <AppPage path="/app/workspace" /> }
export const Team: S = { name: 'Team / Members', render: () => <AppPage path="/app/team" /> }
export const TeamDepartments: S = { name: 'Team / Departments', render: () => <AppPage path="/app/team?tab=departments" /> }
export const TeamInvitations: S = { name: 'Team / Invitations', render: () => <AppPage path="/app/team?tab=invitations" /> }
export const Person: S = { name: 'Team / Person', render: () => <AppPage path={async () => `/app/team/${(await teamMember())}`} /> }
