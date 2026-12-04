import { createFileRoute } from '@tanstack/react-router'
import { AdminOrganizations } from '../../../../modules/admin/pages/Organizations'

export const Route = createFileRoute('/app/admin/organizations/')({ component: AdminOrganizations })
