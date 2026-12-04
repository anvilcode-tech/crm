import { createFileRoute } from '@tanstack/react-router'
import { FinancePage } from '../../../../modules/finance/Finance'

export const Route = createFileRoute('/app/_cabinet/finance/')({ component: FinancePage })
