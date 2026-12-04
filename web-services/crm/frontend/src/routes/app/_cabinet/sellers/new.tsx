import { createFileRoute } from '@tanstack/react-router'
import { NewSeller } from '../../../../modules/sellers/Sellers'

export const Route = createFileRoute('/app/_cabinet/sellers/new')({ component: NewSeller })
