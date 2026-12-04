import { createFileRoute } from '@tanstack/react-router'
import { NewOrder } from '../../../../modules/orders/Orders'

// ?customer=<id> picks the customer (the "New order" button of a customer page)
export const Route = createFileRoute('/app/_cabinet/orders/new')({
  validateSearch: (s: Record<string, unknown>): { customer?: string } => (typeof s.customer === 'string' && s.customer ? { customer: s.customer } : {}),
  component: function Page() {
    return <NewOrder customerId={Route.useSearch().customer} />
  },
})
