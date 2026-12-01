import { createFileRoute } from '@tanstack/react-router'
import { RuleNew } from '../../../../modules/automation/Automation'

export const Route = createFileRoute('/app/_cabinet/automation/new')({ component: RuleNew })
