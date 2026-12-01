import { createFileRoute } from '@tanstack/react-router'
import { TicketDetail } from '../../../../../modules/support/Support'

function Page() {
  const { id } = Route.useParams()
  return <TicketDetail id={id} />
}
export const Route = createFileRoute('/app/_cabinet/support/$id/')({ component: Page })
