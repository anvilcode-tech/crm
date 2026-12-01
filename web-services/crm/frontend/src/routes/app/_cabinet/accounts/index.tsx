import { createFileRoute } from '@tanstack/react-router'
import { AccountsList } from '../../../../modules/accounts/Accounts'

export const Route = createFileRoute('/app/_cabinet/accounts/')({ component: AccountsList })
