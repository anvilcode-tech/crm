import { createFileRoute } from '@tanstack/react-router'
import { NewCustomerContact } from '../../../../../../modules/customers/Customers'

export const Route = createFileRoute('/app/_cabinet/customers/$id/contacts/new')({
  component: function Page() {
    return <NewCustomerContact id={Route.useParams().id} />
  },
})
