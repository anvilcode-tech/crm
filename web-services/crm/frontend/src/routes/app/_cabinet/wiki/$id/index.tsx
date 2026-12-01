import { createFileRoute } from '@tanstack/react-router'
import { ArticleDetail } from '../../../../../modules/wiki/Wiki'

export const Route = createFileRoute('/app/_cabinet/wiki/$id/')({ component: ArticleDetail })
