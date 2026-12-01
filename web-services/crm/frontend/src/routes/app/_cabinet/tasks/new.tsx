import { createFileRoute } from '@tanstack/react-router'
import { TaskNew } from '../../../../modules/tasks/Tasks'

export const Route = createFileRoute('/app/_cabinet/tasks/new')({ component: TaskNew })
