import { createFileRoute } from '@tanstack/react-router'
import { Analytics } from '../../../../modules/analytics/Analytics'

export const Route = createFileRoute('/app/_cabinet/analytics/')({ component: Analytics })
