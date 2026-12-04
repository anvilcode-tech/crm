import { createFileRoute } from '@tanstack/react-router'
import { NewCustomer } from '../../../../modules/customers/Customers'

export const Route = createFileRoute('/app/_cabinet/customers/new')({ component: NewCustomer })
