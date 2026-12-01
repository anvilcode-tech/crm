import { createFileRoute } from '@tanstack/react-router'
import { TicketList } from '../../../../modules/support/Support'

export const Route = createFileRoute('/app/_cabinet/support/')({ component: TicketList })
