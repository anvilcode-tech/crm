import { createFileRoute } from '@tanstack/react-router'
import { TicketEdit } from '../../../../../modules/support/Support'

function Page() {
  const { id } = Route.useParams()
  return <TicketEdit id={id} />
}
export const Route = createFileRoute('/app/_cabinet/support/$id/edit')({ component: Page })
