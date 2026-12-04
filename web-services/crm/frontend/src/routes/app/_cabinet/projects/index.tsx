import { createFileRoute } from '@tanstack/react-router'
import { ProjectsList } from '../../../../modules/projects/Projects'

export const Route = createFileRoute('/app/_cabinet/projects/')({ component: ProjectsList })
