import { createFileRoute } from '@tanstack/react-router'
import { QuoteNew } from '../../../../modules/quotes/Quotes'

export const Route = createFileRoute('/app/_cabinet/quotes/new')({ component: QuoteNew })
