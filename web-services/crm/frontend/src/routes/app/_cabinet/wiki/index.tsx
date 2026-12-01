import { createFileRoute } from '@tanstack/react-router'
import { WikiList } from '../../../../modules/wiki/Wiki'

export const Route = createFileRoute('/app/_cabinet/wiki/')({ component: WikiList })
