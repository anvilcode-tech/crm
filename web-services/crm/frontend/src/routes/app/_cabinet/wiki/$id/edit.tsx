import { createFileRoute } from '@tanstack/react-router'
import { ArticleEdit } from '../../../../../modules/wiki/Wiki'

export const Route = createFileRoute('/app/_cabinet/wiki/$id/edit')({ component: ArticleEdit })
