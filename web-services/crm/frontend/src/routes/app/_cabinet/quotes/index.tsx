import { createFileRoute } from '@tanstack/react-router'
import { QuotesList } from '../../../../modules/quotes/Quotes'

export const Route = createFileRoute('/app/_cabinet/quotes/')({ component: QuotesList })
