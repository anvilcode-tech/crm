import { createFileRoute } from '@tanstack/react-router'
import { NewContact } from '../../../../modules/contacts/Contacts'

export const Route = createFileRoute('/app/_cabinet/contacts/new')({ component: NewContact })
