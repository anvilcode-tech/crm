import { createFileRoute } from '@tanstack/react-router'
import { TaskDetail } from '../../../../../modules/tasks/Tasks'

function Page() {
  const { id } = Route.useParams()
  return <TaskDetail id={id} />
}
export const Route = createFileRoute('/app/_cabinet/tasks/$id/')({ component: Page })
