import { createFileRoute } from '@tanstack/react-router'
import { Pipeline } from '../../../../modules/pipeline/Pipeline'

export const Route = createFileRoute('/app/_cabinet/pipeline/')({ component: Pipeline })
