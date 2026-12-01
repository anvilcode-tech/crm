import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { Reset } from '../../modules/auth/Auth'

export const Route = createFileRoute('/app/reset')({
  validateSearch: z.object({ token: z.string().optional() }),
  component: Reset,
})
