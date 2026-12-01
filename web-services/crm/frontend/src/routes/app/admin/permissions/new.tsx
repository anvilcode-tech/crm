import { createFileRoute } from '@tanstack/react-router'
import { AdminPermissionPage } from '@lab/admin/pages/Permissions'

export const Route = createFileRoute('/app/admin/permissions/new')({
  component: () => <AdminPermissionPage mode="new" />,
})
