import { createFileRoute } from '@tanstack/react-router'
import { TimeTracking } from '../../../../modules/time-tracking/TimeTracking'

export const Route = createFileRoute('/app/_cabinet/time-tracking/')({ component: TimeTracking })
