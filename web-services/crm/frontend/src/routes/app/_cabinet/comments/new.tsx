import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { CommentNew } from '../../../../modules/comments/Comments'

export const Route = createFileRoute('/app/_cabinet/comments/new')({
  validateSearch: z.object({ entity_type: z.string().optional().catch(undefined), entity_id: z.string().optional().catch(undefined) }),
  component: CommentNew,
})
