import { createFileRoute } from '@tanstack/react-router'
import { Signup } from '../../modules/auth/Auth'

export const Route = createFileRoute('/app/signup')({
  component: Signup,
})
