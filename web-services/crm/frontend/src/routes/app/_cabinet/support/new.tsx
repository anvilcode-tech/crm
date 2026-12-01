import { createFileRoute } from '@tanstack/react-router'
import { TicketNew } from '../../../../modules/support/Support'

export const Route = createFileRoute('/app/_cabinet/support/new')({ component: TicketNew })
