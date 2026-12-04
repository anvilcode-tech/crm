import { createFileRoute } from '@tanstack/react-router'
import { EditCustomer } from '../../../../../modules/customers/Customers'

export const Route = createFileRoute('/app/_cabinet/customers/$id/edit')({
  component: function Page() {
    return <EditCustomer id={Route.useParams().id} />
  },
})
