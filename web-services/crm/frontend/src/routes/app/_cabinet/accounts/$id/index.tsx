import { createFileRoute } from '@tanstack/react-router'
import { AccountDetail } from '../../../../../modules/accounts/Accounts'

export const Route = createFileRoute('/app/_cabinet/accounts/$id/')({
  component: function Page() {
    return <AccountDetail id={Route.useParams().id} />
  },
})
