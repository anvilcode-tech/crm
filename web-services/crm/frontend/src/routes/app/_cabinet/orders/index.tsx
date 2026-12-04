import { createFileRoute } from '@tanstack/react-router'
import { OrdersList } from '../../../../modules/orders/Orders'

export const Route = createFileRoute('/app/_cabinet/orders/')({ component: OrdersList })
