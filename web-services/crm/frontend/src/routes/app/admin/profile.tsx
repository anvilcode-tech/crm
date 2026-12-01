import { createFileRoute } from '@tanstack/react-router'
import { AdminProfile } from '@lab/admin/pages/Profile'

export const Route = createFileRoute('/app/admin/profile')({
  component: AdminProfile,
})
