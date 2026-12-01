import { createFileRoute } from '@tanstack/react-router'
import { ProductEdit } from '../../../../../modules/inventory/Products'

function Page() {
  const { id } = Route.useParams()
  return <ProductEdit id={id} />
}
export const Route = createFileRoute('/app/_cabinet/inventory/$id/edit')({ component: Page })
