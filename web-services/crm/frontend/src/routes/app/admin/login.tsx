import { createFileRoute } from '@tanstack/react-router'
import { AdminLogin } from '@lab/admin/pages/Login'

export const Route = createFileRoute('/app/admin/login')({
  component: AdminLogin,
})
