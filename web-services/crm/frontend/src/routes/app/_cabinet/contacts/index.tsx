import { createFileRoute } from '@tanstack/react-router'
import { ContactsList, contactsSearch } from '../../../../modules/contacts/Contacts'

export const Route = createFileRoute('/app/_cabinet/contacts/')({
  validateSearch: contactsSearch,
  component: function Page() {
    return <ContactsList search={Route.useSearch()} />
  },
})
