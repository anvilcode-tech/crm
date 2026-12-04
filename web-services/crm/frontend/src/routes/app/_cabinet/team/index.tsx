import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { TeamPage } from '../../../../modules/people/People'

export const Route = createFileRoute('/app/_cabinet/team/')({
  validateSearch: z.object({ tab: z.enum(['members', 'departments', 'invitations']).optional().catch(undefined) }),
  component: function Team() {
    const { tab } = Route.useSearch()
    return <TeamPage tab={tab ?? 'members'} />
  },
})
