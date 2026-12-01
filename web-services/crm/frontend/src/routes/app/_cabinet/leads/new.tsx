import { createFileRoute } from '@tanstack/react-router'
import { NewLead } from '../../../../modules/leads/Leads'

export const Route = createFileRoute('/app/_cabinet/leads/new')({ component: NewLead })
