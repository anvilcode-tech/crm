import { createFileRoute } from '@tanstack/react-router'
import { DocumentDetail } from '../../../../../modules/documents/Documents'

export const Route = createFileRoute('/app/_cabinet/documents/$id/')({ component: DocumentDetail })
