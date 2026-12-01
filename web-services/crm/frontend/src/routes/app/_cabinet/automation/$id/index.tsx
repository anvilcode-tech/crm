import { createFileRoute } from '@tanstack/react-router'
import { RuleDetail } from '../../../../../modules/automation/Automation'

export const Route = createFileRoute('/app/_cabinet/automation/$id/')({ component: RuleDetail })
