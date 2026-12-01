import { createFileRoute } from '@tanstack/react-router'
import { Overview } from '../../../modules/overview/Overview'

export const Route = createFileRoute('/app/_cabinet/')({ component: Overview })
