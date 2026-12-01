import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { AdminTasks } from '@lab/admin/pages/Tasks'

export const Route = createFileRoute('/app/admin/tasks/')({
  validateSearch: z.object({ tab: z.enum(['run', 'all']).optional() }),
  component: AdminTasks,
})
