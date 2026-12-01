import { createFileRoute } from '@tanstack/react-router'
import { AdminRolePage } from '@lab/admin/pages/Roles'

export const Route = createFileRoute('/app/admin/roles/new')({
  component: () => <AdminRolePage mode="new" />,
})
