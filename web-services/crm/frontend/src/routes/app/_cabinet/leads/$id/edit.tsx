import { createFileRoute } from '@tanstack/react-router'
import { EditLead } from '../../../../../modules/leads/Leads'

export const Route = createFileRoute('/app/_cabinet/leads/$id/edit')({
  component: function Page() {
    const { id } = Route.useParams()
    return <EditLead id={id} />
  },
})
