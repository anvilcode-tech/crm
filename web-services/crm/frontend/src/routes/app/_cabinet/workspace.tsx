import { createFileRoute } from '@tanstack/react-router'
import { WorkspaceSettings } from '../../../modules/workspaces/Workspaces'

export const Route = createFileRoute('/app/_cabinet/workspace')({ component: WorkspaceSettings })
