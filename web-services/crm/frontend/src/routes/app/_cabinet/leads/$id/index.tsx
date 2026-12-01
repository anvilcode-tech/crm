import { createFileRoute } from '@tanstack/react-router'
import { LeadDetail } from '../../../../../modules/leads/Leads'

export const Route = createFileRoute('/app/_cabinet/leads/$id/')({
  component: function Page() {
    const { id } = Route.useParams()
    return <LeadDetail id={id} />
  },
})
