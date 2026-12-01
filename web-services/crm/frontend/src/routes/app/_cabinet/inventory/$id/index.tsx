import { createFileRoute } from '@tanstack/react-router'
import { ProductDetail } from '../../../../../modules/inventory/Products'

function Page() {
  const { id } = Route.useParams()
  return <ProductDetail id={id} />
}
export const Route = createFileRoute('/app/_cabinet/inventory/$id/')({ component: Page })
