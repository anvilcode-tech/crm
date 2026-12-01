import { createFileRoute } from '@tanstack/react-router'
import { Forgot } from '../../modules/auth/Auth'

export const Route = createFileRoute('/app/forgot')({
  component: Forgot,
})
