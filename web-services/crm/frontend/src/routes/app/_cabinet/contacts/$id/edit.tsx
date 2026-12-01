import { createFileRoute } from '@tanstack/react-router'
import { EditContact } from '../../../../../modules/contacts/Contacts'

export const Route = createFileRoute('/app/_cabinet/contacts/$id/edit')({
  component: function Page() {
    return <EditContact id={Route.useParams().id} />
  },
})
