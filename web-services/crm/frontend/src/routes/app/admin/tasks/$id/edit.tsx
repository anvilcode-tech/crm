import { createFileRoute } from '@tanstack/react-router'
import { AdminTaskPage } from '@lab/admin/pages/Tasks'

export const Route = createFileRoute('/app/admin/tasks/$id/edit')({
  component: () => <AdminTaskPage mode="edit" />,
})
