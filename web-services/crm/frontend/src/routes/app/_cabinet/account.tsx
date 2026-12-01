import { createFileRoute } from '@tanstack/react-router'
import { Account } from '../../../modules/auth/Auth'

export const Route = createFileRoute('/app/_cabinet/account')({ component: Account })
