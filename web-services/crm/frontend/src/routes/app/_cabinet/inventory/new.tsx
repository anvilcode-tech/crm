import { createFileRoute } from '@tanstack/react-router'
import { ProductNew } from '../../../../modules/inventory/Products'

export const Route = createFileRoute('/app/_cabinet/inventory/new')({ component: ProductNew })
