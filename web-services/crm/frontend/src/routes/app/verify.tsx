import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { Verify } from '../../modules/auth/Auth'

export const Route = createFileRoute('/app/verify')({
  validateSearch: z.object({ token: z.string().optional() }),
  component: Verify,
})
