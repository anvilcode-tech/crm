import { createFileRoute } from '@tanstack/react-router'
import { ProductList } from '../../../../modules/inventory/Products'

export const Route = createFileRoute('/app/_cabinet/inventory/')({ component: ProductList })
