import { createFileRoute } from '@tanstack/react-router'
import { OrderDetail } from '../../../../../modules/orders/Orders'

export const Route = createFileRoute('/app/_cabinet/orders/$id/')({
  component: function Page() {
    return <OrderDetail id={Route.useParams().id} />
  },
})
