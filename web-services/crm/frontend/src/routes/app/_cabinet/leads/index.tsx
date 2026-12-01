import { createFileRoute } from '@tanstack/react-router'
import { LeadsList } from '../../../../modules/leads/Leads'

export const Route = createFileRoute('/app/_cabinet/leads/')({ component: LeadsList })
