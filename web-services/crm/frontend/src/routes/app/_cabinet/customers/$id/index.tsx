import { createFileRoute } from '@tanstack/react-router'
import { CustomerDetail } from '../../../../../modules/customers/Customers'

export const Route = createFileRoute('/app/_cabinet/customers/$id/')({
  component: function Page() {
    return <CustomerDetail id={Route.useParams().id} />
  },
})
