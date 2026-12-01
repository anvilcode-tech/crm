import { createFileRoute } from '@tanstack/react-router'
import { NewAccountContact } from '../../../../../../modules/accounts/Accounts'

export const Route = createFileRoute('/app/_cabinet/accounts/$id/contacts/new')({
  component: function Page() {
    return <NewAccountContact id={Route.useParams().id} />
  },
})
