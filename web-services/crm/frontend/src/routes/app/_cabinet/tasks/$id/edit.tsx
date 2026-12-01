import { createFileRoute } from '@tanstack/react-router'
import { TaskEdit } from '../../../../../modules/tasks/Tasks'

function Page() {
  const { id } = Route.useParams()
  return <TaskEdit id={id} />
}
export const Route = createFileRoute('/app/_cabinet/tasks/$id/edit')({ component: Page })
