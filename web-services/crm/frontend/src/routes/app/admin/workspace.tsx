import { createFileRoute } from '@tanstack/react-router'
import { AdminWorkspace } from '../../../modules/admin/pages/Workspace'

export const Route = createFileRoute('/app/admin/workspace')({
  component: AdminWorkspace,
})
