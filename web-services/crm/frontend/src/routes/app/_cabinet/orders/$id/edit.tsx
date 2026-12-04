import { createFileRoute } from '@tanstack/react-router'
import { EditOrder } from '../../../../../modules/orders/Orders'

export const Route = createFileRoute('/app/_cabinet/orders/$id/edit')({
  component: function Page() {
    return <EditOrder id={Route.useParams().id} />
  },
})
