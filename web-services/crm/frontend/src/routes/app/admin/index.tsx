import { createFileRoute } from '@tanstack/react-router'
import { AdminUsers } from '@lab/admin/pages/Users'

export const Route = createFileRoute('/app/admin/')({
  component: AdminUsers,
})
