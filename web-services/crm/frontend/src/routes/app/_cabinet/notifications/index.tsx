import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { Notifications } from '../../../../modules/notifications/Notifications'

export const Route = createFileRoute('/app/_cabinet/notifications/')({
  validateSearch: z.object({ user_id: z.string().optional().catch(undefined) }),
  component: Notifications,
})
