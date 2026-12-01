import { createFileRoute } from '@tanstack/react-router'
import { TaskList } from '../../../../modules/tasks/Tasks'

export const Route = createFileRoute('/app/_cabinet/tasks/')({ component: TaskList })
