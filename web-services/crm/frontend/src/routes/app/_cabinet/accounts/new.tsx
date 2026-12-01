import { createFileRoute } from '@tanstack/react-router'
import { NewAccount } from '../../../../modules/accounts/Accounts'

export const Route = createFileRoute('/app/_cabinet/accounts/new')({ component: NewAccount })
