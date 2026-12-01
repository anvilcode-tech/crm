import { createFileRoute } from '@tanstack/react-router'
import { ContactDetail } from '../../../../../modules/contacts/Contacts'

export const Route = createFileRoute('/app/_cabinet/contacts/$id/')({
  component: function Page() {
    return <ContactDetail id={Route.useParams().id} />
  },
})
