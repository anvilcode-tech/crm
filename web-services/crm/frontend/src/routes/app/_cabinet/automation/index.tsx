import { createFileRoute } from '@tanstack/react-router'
import { RulesList } from '../../../../modules/automation/Automation'

export const Route = createFileRoute('/app/_cabinet/automation/')({ component: RulesList })
