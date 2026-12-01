import { createFileRoute } from '@tanstack/react-router'
import { DocumentEdit } from '../../../../../modules/documents/Documents'

export const Route = createFileRoute('/app/_cabinet/documents/$id/edit')({ component: DocumentEdit })
