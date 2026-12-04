import { createFileRoute } from '@tanstack/react-router'
import { CustomersList } from '../../../../modules/customers/Customers'

export const Route = createFileRoute('/app/_cabinet/customers/')({ component: CustomersList })
