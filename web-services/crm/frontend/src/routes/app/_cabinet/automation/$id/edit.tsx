import { createFileRoute } from '@tanstack/react-router'
import { RuleEdit } from '../../../../../modules/automation/Automation'

export const Route = createFileRoute('/app/_cabinet/automation/$id/edit')({ component: RuleEdit })
