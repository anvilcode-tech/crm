import { createFileRoute } from '@tanstack/react-router'
import { AdminRoles } from '@lab/admin/pages/Roles'

export const Route = createFileRoute('/app/admin/roles/')({
  component: AdminRoles,
})
