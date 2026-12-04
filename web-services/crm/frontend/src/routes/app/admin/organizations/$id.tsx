import { createFileRoute } from '@tanstack/react-router'
import { AdminOrganization } from '../../../../modules/admin/pages/Organizations'

export const Route = createFileRoute('/app/admin/organizations/$id')({
  component: function Page() {
    return <AdminOrganization id={Route.useParams().id} />
  },
})
