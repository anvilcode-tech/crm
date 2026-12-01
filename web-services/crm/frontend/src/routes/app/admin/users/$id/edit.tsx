import { createFileRoute } from '@tanstack/react-router'
import { AdminUserPage } from '@lab/admin/pages/Users'

export const Route = createFileRoute('/app/admin/users/$id/edit')({
  component: () => <AdminUserPage mode="edit" />,
})
