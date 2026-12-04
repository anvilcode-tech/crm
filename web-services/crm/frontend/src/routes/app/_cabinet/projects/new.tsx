import { createFileRoute } from '@tanstack/react-router'
import { NewProject } from '../../../../modules/projects/Projects'

export const Route = createFileRoute('/app/_cabinet/projects/new')({ component: NewProject })
