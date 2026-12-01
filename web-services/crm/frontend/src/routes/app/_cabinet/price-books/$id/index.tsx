import { createFileRoute } from '@tanstack/react-router'
import { PriceBookDetail } from '../../../../../modules/price-books/PriceBooks'

function Page() {
  const { id } = Route.useParams()
  return <PriceBookDetail id={id} />
}
export const Route = createFileRoute('/app/_cabinet/price-books/$id/')({ component: Page })
