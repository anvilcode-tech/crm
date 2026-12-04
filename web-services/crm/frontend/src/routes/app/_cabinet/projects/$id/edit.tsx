import { createFileRoute } from '@tanstack/react-router'
import { EditProject } from '../../../../../modules/projects/Projects'

export const Route = createFileRoute('/app/_cabinet/projects/$id/edit')({
  component: function Page() {
    return <EditProject id={Route.useParams().id} />
  },
})
