import { createFileRoute } from '@tanstack/react-router'
import { QuoteEdit } from '../../../../../modules/quotes/Quotes'

export const Route = createFileRoute('/app/_cabinet/quotes/$id/edit')({ component: QuoteEdit })
