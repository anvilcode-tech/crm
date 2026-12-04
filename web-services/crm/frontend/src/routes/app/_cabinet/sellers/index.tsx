import { createFileRoute } from '@tanstack/react-router'
import { SellersList } from '../../../../modules/sellers/Sellers'

export const Route = createFileRoute('/app/_cabinet/sellers/')({ component: SellersList })
