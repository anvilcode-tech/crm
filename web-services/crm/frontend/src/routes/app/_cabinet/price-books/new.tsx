import { createFileRoute } from '@tanstack/react-router'
import { PriceBookNew } from '../../../../modules/price-books/PriceBooks'

export const Route = createFileRoute('/app/_cabinet/price-books/new')({ component: PriceBookNew })
