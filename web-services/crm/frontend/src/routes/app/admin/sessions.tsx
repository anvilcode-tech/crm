import { createFileRoute } from '@tanstack/react-router'
import { AdminSessions } from '@lab/admin/pages/Sessions'

export const Route = createFileRoute('/app/admin/sessions')({
  component: AdminSessions,
})
