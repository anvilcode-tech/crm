import { createFileRoute } from '@tanstack/react-router'
import { AdminPermissions } from '@lab/admin/pages/Permissions'

export const Route = createFileRoute('/app/admin/permissions/')({
  component: AdminPermissions,
})
