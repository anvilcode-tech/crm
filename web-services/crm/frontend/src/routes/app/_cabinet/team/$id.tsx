import { createFileRoute } from '@tanstack/react-router'
import { PersonPage } from '../../../../modules/people/People'

export const Route = createFileRoute('/app/_cabinet/team/$id')({
  component: function Person() {
    const { id } = Route.useParams()
    return <PersonPage key={id} id={id} />
  },
})
