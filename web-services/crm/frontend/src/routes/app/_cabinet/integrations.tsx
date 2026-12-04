import { createFileRoute } from '@tanstack/react-router'
import { Integrations } from '../../../modules/integrations/Integrations'

export const Route = createFileRoute('/app/_cabinet/integrations')({ component: Integrations })
