import { createFileRoute } from '@tanstack/react-router'
import { EditAccount } from '../../../../../modules/accounts/Accounts'

export const Route = createFileRoute('/app/_cabinet/accounts/$id/edit')({
  component: function Page() {
    return <EditAccount id={Route.useParams().id} />
  },
})
