import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { Login } from '../../modules/auth/Auth'

export const Route = createFileRoute('/app/login')({
  validateSearch: z.object({ deleted: z.string().optional().catch(undefined), changed: z.string().optional().catch(undefined) }),
  component: Login,
})
