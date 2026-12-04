import { createFileRoute } from '@tanstack/react-router'
import { EditSeller } from '../../../../../modules/sellers/Sellers'

export const Route = createFileRoute('/app/_cabinet/sellers/$id/edit')({
  component: function Page() {
    return <EditSeller id={Route.useParams().id} />
  },
})
