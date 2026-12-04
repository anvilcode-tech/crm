import { createFileRoute } from '@tanstack/react-router'
import { WorkspacesPage } from '../../../../modules/workspaces/Workspaces'

export const Route = createFileRoute('/app/_cabinet/workspaces/')({ component: WorkspacesPage })
