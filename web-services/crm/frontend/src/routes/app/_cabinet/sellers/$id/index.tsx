import { createFileRoute } from '@tanstack/react-router'
import { SellerDetail } from '../../../../../modules/sellers/Sellers'

export const Route = createFileRoute('/app/_cabinet/sellers/$id/')({
  component: function Page() {
    return <SellerDetail id={Route.useParams().id} />
  },
})
