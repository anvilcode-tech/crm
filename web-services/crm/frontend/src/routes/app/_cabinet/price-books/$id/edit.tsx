import { createFileRoute } from '@tanstack/react-router'
import { PriceBookEdit } from '../../../../../modules/price-books/PriceBooks'

function Page() {
  const { id } = Route.useParams()
  return <PriceBookEdit id={id} />
}
export const Route = createFileRoute('/app/_cabinet/price-books/$id/edit')({ component: Page })
