import { createFileRoute } from '@tanstack/react-router'
import { QuoteDetail } from '../../../../../modules/quotes/Quotes'

export const Route = createFileRoute('/app/_cabinet/quotes/$id/')({ component: QuoteDetail })
